//! Windows OCR uses installed language resources and in-memory grayscale pixels.
use crate::error::Error;
use windows::{
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
};

pub fn extract(data: &[u8]) -> Result<String, Error> {
    let image = image::load_from_memory_with_format(data, image::ImageFormat::Png)
        .map_err(|_| Error::BadInput)?
        .into_luma8();
    let max = OcrEngine::MaxImageDimension().map_err(|_| Error::MissingComponent)?;
    if image.width().max(image.height()) > max {
        return Err(Error::CaptureLimit);
    }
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
    let engine =
        OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| Error::MissingComponent)?;
    let result = engine
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.join())
        .map_err(|_| Error::Io)?;
    let text = result.Text().map_err(|_| Error::Io)?.to_string();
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
