// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { OcrReview, appendExtract } from '../src/components/ocr-review'

it('keeps the original and allows the user to undo digit spacing changes', () => {
  const original = '第 1 2 题\n1 20  90\nx + 7'
  function Editor() {
    const [value, change] = useState(original)
    return <OcrReview {...{ original, value, change }} />
  }
  render(<Editor />)
  const field = screen.getByLabelText<HTMLTextAreaElement>('本机识别结果')
  expect(field.value).toBe(original)
  fireEvent.click(screen.getByText('合并数字间的单空格'))
  expect(field.value).toBe('第 12 题\n120  90\nx + 7')
  fireEvent.click(screen.getByText('撤销合并'))
  expect(field.value).toBe(original)
  fireEvent.change(field, { target: { value: 'x + y' } })
  fireEvent.click(screen.getByText('恢复识别原文'))
  expect(appendExtract('求解', field.value)).toBe('求解\n' + original)
})
