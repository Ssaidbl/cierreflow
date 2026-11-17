import { createBrowserRouter } from 'react-router'

import { HomePage } from '@/app/routes/home-page'
import { NotFoundPage } from '@/app/routes/not-found-page'

export const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '*', element: <NotFoundPage /> },
])
