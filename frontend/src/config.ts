const raw = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')

export const API_BASE_URL = raw
export const usesMocks = raw.length === 0 && import.meta.env.DEV
export const missingApiBaseUrl = raw.length === 0 && !import.meta.env.DEV
