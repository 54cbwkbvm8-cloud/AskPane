import { getCurrentWindow } from '@tauri-apps/api/window'
import { lazy, Suspense } from 'react'
import { native } from './desktop/api'
import { createRoot } from 'react-dom/client'
import { initialAppearance, resolveTheme, setDesignTokens } from './design/theme'
import { App } from './pages/app'
import './style.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
const appearance = initialAppearance()
setDesignTokens(resolveTheme(appearance.theme, matchMedia('(prefers-color-scheme: dark)').matches),
  appearance.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches)
const CaptureOverlay = lazy(() => import('./pages/capture-overlay').then(module => ({ default: module.CaptureOverlay })))
createRoot(root).render(native && getCurrentWindow().label === 'capture'
  ? <Suspense><CaptureOverlay /></Suspense> : <App />)
