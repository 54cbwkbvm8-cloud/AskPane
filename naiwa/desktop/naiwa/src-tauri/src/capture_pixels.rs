use crate::error::Error;
use image::{codecs::png::PngEncoder, ExtendedColorType, ImageEncoder, RgbImage};
use serde::{Deserialize, Serialize};
use std::io::{self, Write};

const MAX_PIXELS: u32 = 3840 * 2160;
const MAX_EDGE: u32 = 8192;
const MAX_PNG_BYTES: usize = 24 * 1024 * 1024;
const MIN_SELECTION: u32 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl Bounds {
    pub fn check(self) -> Result<usize, Error> {
        let pixels = self
            .width
            .checked_mul(self.height)
            .ok_or(Error::CaptureLimit)?;
        if pixels == 0
            || pixels > MAX_PIXELS
            || self.width > MAX_EDGE
            || self.height > MAX_EDGE
            || self.x.checked_add(self.width as i32).is_none()
            || self.y.checked_add(self.height as i32).is_none()
        {
            return Err(Error::CaptureLimit);
        }
        Ok(pixels as usize)
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub start: [i32; 2],
    pub end: [i32; 2],
}

pub fn selected(bounds: Bounds, selection: Selection) -> Result<Bounds, Error> {
    bounds.check()?;
    let [x1, y1] = selection.start;
    let [x2, y2] = selection.end;
    let left = x1.min(x2).clamp(0, bounds.width as i32);
    let top = y1.min(y2).clamp(0, bounds.height as i32);
    let right = x1.max(x2).clamp(0, bounds.width as i32);
    let bottom = y1.max(y2).clamp(0, bounds.height as i32);
    let width = (right - left) as u32;
    let height = (bottom - top) as u32;
    if width < MIN_SELECTION || height < MIN_SELECTION {
        return Err(Error::CaptureEmpty);
    }
    Ok(Bounds {
        x: left,
        y: top,
        width,
        height,
    })
}

pub fn crop(frame: RgbImage, source: Bounds, selection: Selection) -> Result<RgbImage, Error> {
    if frame.dimensions() != (source.width, source.height) {
        return Err(Error::CaptureTarget);
    }
    let bounds = selected(source, selection)?;
    Ok(image::imageops::crop_imm(
        &frame,
        bounds.x as u32,
        bounds.y as u32,
        bounds.width,
        bounds.height,
    )
    .to_image())
}

#[derive(Default)]
struct PngBuffer(Vec<u8>);

impl Write for PngBuffer {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        if data.len() > MAX_PNG_BYTES - self.0.len() {
            return Err(io::Error::other("capture byte limit"));
        }
        self.0.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub fn encode(frame: &RgbImage) -> Result<Vec<u8>, Error> {
    let mut bytes = PngBuffer::default();
    PngEncoder::new(&mut bytes)
        .write_image(
            frame.as_raw(),
            frame.width(),
            frame.height(),
            ExtendedColorType::Rgb8,
        )
        .map_err(|_| Error::CaptureLimit)?;
    Ok(bytes.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgb;

    #[test]
    fn crops_in_physical_pixels_with_reversed_drag_and_negative_monitor_origin() {
        let source = Bounds {
            x: -1920,
            y: -1080,
            width: 16,
            height: 12,
        };
        let frame = RgbImage::from_fn(source.width, source.height, |x, y| {
            Rgb([x as u8, y as u8, 0])
        });
        let crop = crop(
            frame,
            source,
            Selection {
                start: [10, 9],
                end: [2, 3],
            },
        )
        .unwrap();
        assert_eq!(crop.dimensions(), (8, 6));
        assert_eq!(*crop.get_pixel(0, 0), Rgb([2, 3, 0]));
        assert_eq!(*crop.get_pixel(7, 5), Rgb([9, 8, 0]));
    }

    #[test]
    fn clips_to_the_monitor_and_rejects_empty_or_unbounded_capture() {
        let source = Bounds {
            x: -200,
            y: 20,
            width: 100,
            height: 80,
        };
        let edges = selected(
            source,
            Selection {
                start: [-20, -20],
                end: [200, 80],
            },
        )
        .unwrap();
        assert_eq!(
            edges,
            Bounds {
                x: 0,
                y: 0,
                width: 100,
                height: 80
            }
        );
        assert_eq!(
            selected(
                source,
                Selection {
                    start: [7, 6],
                    end: [8, 7]
                }
            ),
            Err(Error::CaptureEmpty)
        );
        assert_eq!(
            Bounds {
                width: 1 << 31,
                ..source
            }
            .check(),
            Err(Error::CaptureLimit)
        );
        assert_eq!(
            Bounds {
                x: i32::MAX,
                ..source
            }
            .check(),
            Err(Error::CaptureLimit)
        );
    }
}
