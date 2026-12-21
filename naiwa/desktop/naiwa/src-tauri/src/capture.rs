use crate::{
    capture_pixels::{self, Bounds, Selection},
    error::Error,
    pet::Pet,
    screen_win32, Shutdown,
};
use image::RgbImage;
use serde::{Deserialize, Serialize};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    ipc::Response,
    webview::{NewWindowResponse, WebviewWindowBuilder},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WindowEvent,
};
use tokio::sync::oneshot;

const OVERLAY: &str = "capture";
const SELECT_LIMIT: Duration = Duration::from_secs(90);

#[derive(Default)]
pub struct Capture {
    in_progress: AtomicBool,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    hint: Option<(Bounds, Instant)>,
    frame: Option<Raw>,
    preview: Option<Preview>,
    outcome: Option<(u32, Result<ImageInfo, Error>)>,
}

struct Raw {
    bounds: Bounds,
    started: Instant,
    pixels: RgbImage,
    selector: Vec<u8>,
    restore_main: RestoreMain,
    completion: oneshot::Sender<Result<CaptureReply, Error>>,
}

struct Preview {
    ticket: u32,
    grant: Option<(String, Instant)>,
    data: Vec<u8>,
}

#[derive(Clone, Copy, Serialize)]
pub struct ImageInfo {
    pub ticket: u32,
    pub width: u32,
    pub height: u32,
    pub source: Mode,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[serde(skip_deserializing)]
    File,
    Region,
    Screen,
}

#[derive(Serialize)]
pub struct Display {
    bounds: Bounds,
    scale: f64,
    preferred: bool,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CaptureReply {
    Authorized { grant: String },
    Extracted { text: String },
    Pending,
    Displays { displays: Vec<Display> },
    Selecting { bounds: Bounds },
    Preview { image: ImageInfo },
    Done,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    PickImage,
    Extract {
        ticket: u32,
    },
    Authorize {
        ticket: u32,
    },
    List,
    Start {
        request: u32,
        mode: Mode,
        bounds: Bounds,
    },
    Outcome {
        request: u32,
    },
    Frame,
    Commit {
        selection: Selection,
    },
    Cancel,
    Clear,
}

struct RestoreMain {
    window: WebviewWindow,
    show: bool,
    focus: bool,
}

impl Drop for RestoreMain {
    fn drop(&mut self) {
        if self.show && !self.window.state::<Shutdown>().started() {
            let _ = self.window.show();
            if self.focus {
                let _ = self.window.set_focus();
            }
        }
    }
}

struct Reservation<'a>(&'a AtomicBool);
impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

impl Capture {
    pub fn consume(&self, grant: &str) -> Result<Vec<u8>, Error> {
        let mut state = self.state.lock().map_err(|_| Error::Io)?;
        if !state
            .preview
            .as_ref()
            .and_then(|p| p.grant.as_ref())
            .is_some_and(|(token, created)| {
                token == grant && created.elapsed() < Duration::from_secs(30)
            })
        {
            return Err(Error::AttachmentConsent);
        }
        state.outcome = None;
        Ok(state.preview.take().ok_or(Error::CaptureEmpty)?.data)
    }

    fn begin(&self) -> Result<Reservation<'_>, Error> {
        if self.in_progress.swap(true, Ordering::AcqRel) {
            Err(Error::Busy)
        } else {
            Ok(Reservation(&self.in_progress))
        }
    }

    pub fn active(&self) -> bool {
        self.in_progress.load(Ordering::Acquire)
            || self.state.lock().is_ok_and(|state| state.frame.is_some())
    }

    pub fn remember_target(&self) {
        if let Ok(mut state) = self.state.lock() {
            state.hint = screen_win32::foreground_monitor().map(|bounds| (bounds, Instant::now()));
        }
    }

    pub fn discard(&self) {
        let state = self
            .state
            .lock()
            .ok()
            .map(|mut state| std::mem::take(&mut *state));
        drop(state);
    }

    fn take_frame(&self) -> Option<Raw> {
        self.state.lock().ok()?.frame.take()
    }

    fn clear_preview(&self) -> Result<(), Error> {
        let mut state = self.state.lock().map_err(|_| Error::Io)?;
        state.preview = None;
        state.outcome = None;
        Ok(())
    }

    fn outcome(&self, request: u32) -> Result<CaptureReply, Error> {
        let state = self.state.lock().map_err(|_| Error::Io)?;
        match state.outcome {
            Some((id, result)) if id == request => {
                result.map(|image| CaptureReply::Preview { image })
            }
            _ => Ok(CaptureReply::Pending),
        }
    }
}

fn displays(window: &WebviewWindow, capture: &Capture) -> Result<Vec<Display>, Error> {
    let current = window.current_monitor().map_err(|_| Error::CaptureTarget)?;
    let hint = capture
        .state
        .lock()
        .map_err(|_| Error::Io)?
        .hint
        .filter(|(_, time)| time.elapsed() <= Duration::from_secs(15))
        .map(|(bounds, _)| bounds);
    Ok(window
        .available_monitors()
        .map_err(|_| Error::CaptureTarget)?
        .into_iter()
        .map(|monitor| {
            let position = monitor.position();
            let size = monitor.size();
            let bounds = Bounds {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            };
            Display {
                bounds,
                scale: monitor.scale_factor(),
                preferred: hint.map_or_else(
                    || {
                        current
                            .as_ref()
                            .is_some_and(|value| value.position() == position)
                    },
                    |hint| hint == bounds,
                ),
            }
        })
        .collect())
}

async fn hidden_frame(
    window: &WebviewWindow,
    bounds: Bounds,
    handle: isize,
) -> Result<RgbImage, Error> {
    let before_hide = screen_win32::compositor_refresh()?;
    if screen_win32::visible(handle as _) {
        window.hide().map_err(|_| Error::CaptureTarget)?;
    }
    tokio::time::timeout(Duration::from_secs(1), async {
        while screen_win32::visible(handle as _) {
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
    })
    .await
    .map_err(|_| Error::Timeout)?;
    let pet = window.state::<Pet>();
    pet.for_capture(|| async {
        tokio::time::timeout(
            Duration::from_secs(3),
            tauri::async_runtime::spawn_blocking(move || {
                screen_win32::flush_compositor(before_hide)?;
                if screen_win32::visible(handle as _) {
                    return Err(Error::CaptureTarget);
                }
                screen_win32::snapshot(bounds)
            }),
        )
        .await
        .map_err(|_| Error::Timeout)?
        .map_err(|_| Error::CaptureTarget)?
    })
    .await
}

async fn selector_window(app: &AppHandle, bounds: Bounds, started: Instant) -> Result<(), Error> {
    let overlay = WebviewWindowBuilder::new(
        app,
        OVERLAY,
        WebviewUrl::App("index.html?capture=region".into()),
    )
    .title("AskPane · 区域截图")
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .devtools(false)
    .visible(false)
    .on_navigation(crate::trusted_navigation)
    .on_new_window(|_, _| NewWindowResponse::Deny)
    .on_download(|_, _| false)
    .build()
    .map_err(|_| Error::CaptureTarget)?;
    let handle = app.clone();
    overlay.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let capture = handle.state::<Capture>();
            let frame = if let Ok(mut state) = capture.state.lock() {
                if state
                    .frame
                    .as_ref()
                    .is_some_and(|frame| frame.started == started)
                {
                    state.frame.take()
                } else {
                    None
                }
            } else {
                None
            };
            drop(frame);
        }
    });
    let show = overlay
        .set_position(PhysicalPosition::new(bounds.x, bounds.y))
        .and_then(|()| overlay.set_size(PhysicalSize::new(bounds.width, bounds.height)))
        .and_then(|()| overlay.set_fullscreen(true))
        .and_then(|()| overlay.show())
        .and_then(|()| overlay.set_focus());
    let hwnd = overlay.hwnd().ok().map(|handle| handle.0 as isize);
    if show.is_err() || hwnd.is_none() {
        let _ = overlay.destroy();
        return Err(Error::CaptureTarget);
    }
    let hwnd = hwnd.ok_or(Error::CaptureTarget)?;
    // Fullscreen removes the native frame. Confirm the actual client area,
    // since DPI-aware outer sizing alone does not locate the image surface.
    if tokio::time::timeout(Duration::from_secs(2), async {
        while screen_win32::client_bounds(hwnd as _) != Some(bounds) {
            tokio::time::sleep(Duration::from_millis(15)).await;
        }
    })
    .await
    .is_err()
    {
        let _ = overlay.destroy();
        return Err(Error::CaptureTarget);
    }
    let expires = overlay.clone();
    let owner = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SELECT_LIMIT).await;
        // Only the window instance created for this selection can expire it.
        let capture = owner.state::<Capture>();
        let matching = capture.state.lock().is_ok_and(|state| {
            state
                .frame
                .as_ref()
                .is_some_and(|frame| frame.started == started)
        });
        if matching {
            let _ = expires.destroy();
        }
    });
    Ok(())
}

async fn prepare(
    window: &WebviewWindow,
    mode: Mode,
    bounds: Bounds,
) -> Result<CaptureReply, Error> {
    let capture = window.state::<Capture>();
    if window.get_webview_window(OVERLAY).is_some() || !window.is_focused().unwrap_or(false) {
        return Err(Error::CaptureTarget);
    }
    bounds.check()?;
    if !displays(window, &capture)?
        .iter()
        .any(|display| display.bounds == bounds)
    {
        return Err(Error::CaptureTarget);
    }
    let handle = window.hwnd().map_err(|_| Error::CaptureTarget)?.0 as isize;
    let restore_main = RestoreMain {
        window: window.clone(),
        show: screen_win32::visible(handle as _),
        focus: screen_win32::foreground() as isize == handle,
    };
    let protection = screen_win32::CaptureProtection::new(handle)?;
    if !tauri::async_runtime::spawn_blocking(move || screen_win32::request_consent(handle))
        .await
        .map_err(|_| Error::Io)??
    {
        return Err(Error::Cancelled);
    }
    if window.state::<Shutdown>().started()
        || !displays(window, &capture)?
            .iter()
            .any(|display| display.bounds == bounds)
    {
        return Err(Error::CaptureTarget);
    }
    {
        let mut state = capture.state.lock().map_err(|_| Error::Io)?;
        state.hint = None;
    }
    let pixels = hidden_frame(window, bounds, handle).await?;
    drop(protection);
    if window.state::<Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    if let Mode::Screen = mode {
        return save_preview(&capture, &window.state::<Shutdown>(), mode, pixels).await;
    }
    let (pixels, selector) = tauri::async_runtime::spawn_blocking(move || {
        let small = if pixels.width() > 1600 || pixels.height() > 1000 {
            let ratio =
                (1600.0 / f64::from(pixels.width())).min(1000.0 / f64::from(pixels.height()));
            Some(image::imageops::thumbnail(
                &pixels,
                (f64::from(pixels.width()) * ratio).round() as u32,
                (f64::from(pixels.height()) * ratio).round() as u32,
            ))
        } else {
            None
        };
        let encoded = capture_pixels::encode(small.as_ref().unwrap_or(&pixels))?;
        Ok::<_, Error>((pixels, encoded))
    })
    .await
    .map_err(|_| Error::Io)??;
    let started = Instant::now();
    let (completion, preview) = oneshot::channel();
    {
        let mut state = capture.state.lock().map_err(|_| Error::Io)?;
        state.preview = None;
        state.frame = Some(Raw {
            bounds,
            started,
            pixels,
            selector,
            restore_main,
            completion,
        });
    }
    if let Err(error) = selector_window(window.app_handle(), bounds, started).await {
        drop(capture.take_frame());
        return Err(error);
    }
    // The initiating request owns the preview handoff. Closing the selector
    // drops its sender and restores the window even when no crop is confirmed.
    preview.await.map_err(|_| Error::Cancelled)?
}

async fn save_preview(
    capture: &Capture,
    shutdown: &Shutdown,
    source: Mode,
    pixels: RgbImage,
) -> Result<CaptureReply, Error> {
    let image = ImageInfo {
        ticket: getrandom::u32().map_err(|_| Error::Io)?,
        width: pixels.width(),
        height: pixels.height(),
        source,
    };
    let data = tauri::async_runtime::spawn_blocking(move || capture_pixels::encode(&pixels))
        .await
        .map_err(|_| Error::Io)??;
    let mut state = capture.state.lock().map_err(|_| Error::Io)?;
    if shutdown.started() {
        return Err(Error::Cancelled);
    }
    state.preview = Some(Preview {
        ticket: image.ticket,
        grant: None,
        data,
    });
    Ok(CaptureReply::Preview { image })
}

#[tauri::command]
pub async fn screenshot_control(
    window: WebviewWindow,
    operation: Operation,
) -> Result<CaptureReply, Error> {
    if window.state::<Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let capture = window.state::<Capture>();
    match (window.label(), operation) {
        ("main", Operation::PickImage) => {
            let _lease = capture.begin()?;
            let path = crate::file_picker::select_files(
                window.clone(),
                "选择用于识别的图片",
                "图片\0*.png;*.jpg;*.jpeg;*.webp;*.bmp\0",
                false,
            )
            .await?
            .pop()
            .ok_or(Error::Cancelled)?;
            let pixels =
                tauri::async_runtime::spawn_blocking(move || crate::avatar::picture(&path))
                    .await
                    .map_err(|_| Error::Io)??;
            capture.clear_preview()?;
            save_preview(&capture, &window.state::<Shutdown>(), Mode::File, pixels).await
        }
        ("main", Operation::Extract { ticket }) => {
            let _lease = capture.begin()?;
            let bytes = capture
                .state
                .lock()
                .map_err(|_| Error::Io)?
                .preview
                .as_ref()
                .filter(|p| p.ticket == ticket)
                .ok_or(Error::CaptureEmpty)?
                .data
                .clone();
            let text = tauri::async_runtime::spawn_blocking(move || crate::ocr::extract(&bytes))
                .await
                .map_err(|_| Error::Io)??;
            Ok(CaptureReply::Extracted { text })
        }
        ("main", Operation::Authorize { ticket }) => {
            let _lease = capture.begin()?;
            let handle = window.hwnd().map_err(|_| Error::Io)?.0 as isize;
            {
                let state = capture.state.lock().map_err(|_| Error::Io)?;
                let picture = state
                    .preview
                    .as_ref()
                    .filter(|p| p.ticket == ticket)
                    .ok_or(Error::CaptureEmpty)?;
                if picture.data.len() > 8 * 1024 * 1024 {
                    return Err(Error::CaptureLimit);
                }
            }
            if !tauri::async_runtime::spawn_blocking(move||screen_win32::local_consent(handle,"发送图片","确认将预览中的整张图片和问题发送至 DeepSeek 官方 API？图片可能包含隐私信息，服务可能收费。仅授权本次提问。")).await.map_err(|_|Error::Io)??{return Err(Error::Cancelled)}
            let mut state = capture.state.lock().map_err(|_| Error::Io)?;
            let picture = state
                .preview
                .as_mut()
                .filter(|p| p.ticket == ticket)
                .ok_or(Error::CaptureEmpty)?;
            let mut token = [0u8; 16];
            getrandom::fill(&mut token).map_err(|_| Error::Io)?;
            let grant = format!("{:032x}", u128::from_le_bytes(token));
            picture.grant = Some((grant.clone(), Instant::now()));
            Ok(CaptureReply::Authorized { grant })
        }
        ("main", Operation::List) => Ok(CaptureReply::Displays {
            displays: displays(&window, &capture)?,
        }),
        (
            "main",
            Operation::Start {
                request,
                mode,
                bounds,
            },
        ) => {
            let _reservation = capture.begin()?;
            capture.state.lock().map_err(|_| Error::Io)?.outcome = None;
            let reply = prepare(&window, mode, bounds).await;
            // Retain one terminal status, never a second image. A returning
            // main WebView may have missed the reply while it was hidden.
            let outcome = match &reply {
                Ok(CaptureReply::Preview { image }) => Ok(*image),
                Err(error) => Err(*error),
                _ => Err(Error::Protocol),
            };
            let mut state = capture.state.lock().map_err(|_| Error::Io)?;
            if !window.state::<Shutdown>().started() {
                state.outcome = Some((request, outcome));
            }
            reply
        }
        ("main", Operation::Outcome { request }) => capture.outcome(request),
        ("main", Operation::Clear) => {
            capture.clear_preview()?;
            Ok(CaptureReply::Done)
        }
        (OVERLAY, Operation::Frame) => {
            let state = capture.state.lock().map_err(|_| Error::Io)?;
            Ok(CaptureReply::Selecting {
                bounds: state.frame.as_ref().ok_or(Error::Cancelled)?.bounds,
            })
        }
        (OVERLAY, Operation::Cancel) => {
            let raw = capture.take_frame().ok_or(Error::Cancelled)?;
            let closed = window.destroy();
            drop(raw);
            closed.map_err(|_| Error::Io)?;
            Ok(CaptureReply::Done)
        }
        (OVERLAY, Operation::Commit { selection }) => {
            let raw = {
                let mut state = capture.state.lock().map_err(|_| Error::Io)?;
                let bounds = state.frame.as_ref().ok_or(Error::Cancelled)?.bounds;
                capture_pixels::selected(bounds, selection)?;
                state.frame.take().ok_or(Error::Cancelled)?
            };
            let Raw {
                bounds,
                pixels,
                restore_main,
                completion,
                ..
            } = raw;
            let reply = async {
                let pixels = tauri::async_runtime::spawn_blocking(move || {
                    capture_pixels::crop(pixels, bounds, selection)
                })
                .await
                .map_err(|_| Error::Io)??;
                save_preview(&capture, &window.state::<Shutdown>(), Mode::Region, pixels).await
            }
            .await;
            let _ = window.destroy();
            drop(restore_main);
            let status = reply
                .as_ref()
                .map(|_| CaptureReply::Done)
                .map_err(|error| *error);
            if completion.send(reply).is_err() {
                let _ = capture.clear_preview();
            }
            status
        }
        _ => Err(Error::Identity),
    }
}

#[tauri::command]
pub fn screenshot_pixels(window: WebviewWindow) -> Result<Response, Error> {
    if window.state::<Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let capture = window.state::<Capture>();
    let state = capture.state.lock().map_err(|_| Error::Io)?;
    let data = match window.label() {
        "main" => state.preview.as_ref().map(|value| &value.data),
        OVERLAY => state.frame.as_ref().map(|value| &value.selector),
        _ => return Err(Error::Identity),
    }
    .ok_or(Error::Cancelled)?;
    Ok(Response::new(data.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_consent_is_required_and_single_use() {
        let capture = Capture::default();
        capture.state.lock().unwrap().preview = Some(Preview {
            data: vec![9],
            ticket: 5,
            grant: Some(("valid".into(), Instant::now())),
        });
        assert_eq!(capture.consume("other"), Err(Error::AttachmentConsent));
        assert_eq!(capture.consume("valid"), Ok(vec![9]));
        assert_eq!(capture.consume("valid"), Err(Error::AttachmentConsent));
    }
    #[test]
    fn outcome_is_request_scoped_and_removed_with_the_preview() {
        let capture = Capture::default();
        {
            let mut state = capture.state.lock().unwrap();
            state.preview = Some(Preview {
                ticket: 1,
                grant: None,
                data: vec![1],
            });
            state.outcome = Some((
                25,
                Ok(ImageInfo {
                    ticket: 1,
                    width: 900,
                    height: 565,
                    source: Mode::Region,
                }),
            ));
        }
        assert!(matches!(capture.outcome(24), Ok(CaptureReply::Pending)));
        assert!(matches!(
            capture.outcome(25),
            Ok(CaptureReply::Preview {
                image: ImageInfo {
                    ticket: 1,
                    width: 900,
                    height: 565,
                    source: Mode::Region
                }
            })
        ));
        assert!(!capture.active());
        capture.clear_preview().unwrap();
        assert!(matches!(capture.outcome(25), Ok(CaptureReply::Pending)));
        assert!(capture.state.lock().unwrap().preview.is_none());
    }

    #[test]
    fn querying_cancelled_capture_never_reactivates_it() {
        let capture = Capture::default();
        capture.state.lock().unwrap().outcome = Some((4, Err(Error::Cancelled)));
        for _ in 0..2 {
            assert!(matches!(capture.outcome(4), Err(Error::Cancelled)));
            assert!(matches!(capture.outcome(5), Ok(CaptureReply::Pending)));
            assert!(!capture.active());
        }
        capture.discard();
        assert!(matches!(capture.outcome(4), Ok(CaptureReply::Pending)));
        assert!(serde_json::from_str::<Operation>(r#"{"kind":"outcome","request":-1}"#).is_err());
        assert!(serde_json::from_str::<Operation>(
            r#"{"kind":"outcome","request":4,"mode":"region"}"#
        )
        .is_err());
    }
}
