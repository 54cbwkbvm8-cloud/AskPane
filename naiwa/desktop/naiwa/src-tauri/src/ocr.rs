//! Windows OCR uses installed language resources and in-memory grayscale pixels.
use crate::error::Error;
use windows::{
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
};

pub fn is_available() -> bool {
    OcrEngine::TryCreateFromUserProfileLanguages().is_ok()
}

pub fn extract(data: &[u8]) -> Result<String, Error> {
    let image = image::load_from_memory_with_format(data, image::ImageFormat::Png)
        .map_err(|_| Error::BadInput)?
        .into_luma8();
    let max = OcrEngine::MaxImageDimension().map_err(|_| Error::MissingComponent)?;
    if image.width().max(image.height()) > max {
        return Err(Error::CaptureLimit);
    }
    let engine =
        OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| Error::MissingComponent)?;
    let first = recognize(&image, &engine)?;
    // A digit between two digits may look like a letter at the original scale.
    // Retry only ambiguous, bounded images. Never substitute characters by hand.
    if ambiguous_numbers(&first) > 0
        && image.width().min(image.height()) >= 80
        && image.width() * image.height() <= 2_000_000
    {
        let smaller = image::imageops::resize(
            &image,
            image.width() * 3 / 4,
            image.height() * 3 / 4,
            image::imageops::FilterType::Triangle,
        );
        if let Ok(second) = recognize(&smaller, &engine) {
            let length = |s: &str| s.chars().filter(|c| !c.is_whitespace()).count();
            if length(&first) == length(&second)
                && ambiguous_numbers(&second) < ambiguous_numbers(&first)
                && second.bytes().filter(u8::is_ascii_digit).count()
                    > first.bytes().filter(u8::is_ascii_digit).count()
            {
                return Ok(second);
            }
        }
    }
    Ok(first)
}

fn ambiguous_numbers(text: &str) -> usize {
    text.as_bytes()
        .windows(3)
        .filter(|s| {
            s[0].is_ascii_digit()
                && matches!(s[1], b'O' | b'S' | b'I' | b'l' | b's' | b'o')
                && s[2].is_ascii_digit()
        })
        .count()
}

fn recognize(image: &image::GrayImage, engine: &OcrEngine) -> Result<String, Error> {
    let writer = DataWriter::new().map_err(|_| Error::MissingComponent)?;
    writer.WriteBytes(image.as_raw()).map_err(|_| Error::Io)?;
    let buffer = writer.DetachBuffer().map_err(|_| Error::Io)?;
    let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
        &buffer,
        BitmapPixelFormat::Gray8,
        image.width() as i32,
        image.height() as i32,
    )
    .map_err(|_| Error::Io)?;
    let result = engine
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.join())
        .map_err(|_| Error::Io)?;
    // OcrResult.Text joins lines, which loses important layout for code and exercises.
    let lines = result.Lines().map_err(|_| Error::Io)?;
    let mut text = String::new();
    for index in 0..lines.Size().map_err(|_| Error::Io)? {
        let line = lines
            .GetAt(index)
            .and_then(|line| line.Text())
            .map_err(|_| Error::Io)?;
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&line.to_string());
    }
    if text.len() > 64 * 1024 {
        return Err(Error::CaptureLimit);
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    #[test]
    fn synthetic_english_bitmap() {
        // A block-font HELLO rendered into a 350x120 physical-pixel image.
        let glyphs = [
            [17, 17, 17, 31, 17, 17, 17],
            [31, 16, 16, 30, 16, 16, 31],
            [16, 16, 16, 16, 16, 16, 31],
            [16, 16, 16, 16, 16, 16, 31],
            [14, 17, 17, 17, 17, 17, 14],
        ];
        let image = image::RgbImage::from_fn(350, 120, |x, y| {
            let col = (x as usize).wrapping_sub(30) / 10;
            let row = (y as usize).wrapping_sub(25) / 10;
            let black =
                col < 30 && row < 7 && col % 6 < 5 && glyphs[col / 6][row] & (16 >> (col % 6)) != 0;
            image::Rgb([if black { 0 } else { 255 }; 3])
        });
        let png = crate::capture_pixels::encode(&image).unwrap();
        let text = super::extract(&png).unwrap();
        assert_eq!(text.replace(' ', "").to_uppercase(), "HELLO");
    }

    #[test]
    fn mixed_study_sheet() {
        let result = super::extract(include_bytes!("fixtures/ocr-study.png")).unwrap();
        let flat = result.replace(' ', "").to_lowercase();
        assert!(result.lines().count() >= 4);
        for token in ["math", "24", "36", "120", "150", "return", "+"] {
            assert!(
                flat.contains(token),
                "missing {token} in synthetic exercise"
            );
        }
    }

    #[test]
    fn multiline_exercise() {
        let text = super::extract(include_bytes!("fixtures/ocr-lines.png")).unwrap();
        let normalized = text.replace(' ', "").to_lowercase();
        assert!(normalized.lines().count() >= 3, "{normalized}");
        assert!(
            normalized.contains("123") && normalized.contains("456") && normalized.contains("789"),
            "{normalized}"
        );
    }

    #[test]
    fn synthetic_profile_bitmap() {
        // GDI+ raster of "中文测试 OCR" at 42 px. Use the actual profile engine.
        let language = super::OcrEngine::TryCreateFromUserProfileLanguages()
            .unwrap()
            .RecognizerLanguage()
            .unwrap()
            .LanguageTag()
            .unwrap()
            .to_string();
        let text = super::extract(include_bytes!("fixtures/ocr-bilingual.png")).unwrap();
        let compact = text.replace(' ', "").to_uppercase();
        if language.starts_with("zh") {
            assert_eq!(compact, "中文测试OCR");
        } else {
            assert!(compact.ends_with("OCR"));
        }
    }
}
