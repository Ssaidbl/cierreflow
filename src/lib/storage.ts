// localStorage puede no existir o lanzar (modo privado, almacenamiento bloqueado).
// Solo se usa para comodidades, nunca para datos que deban persistir.
export function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Sin almacenamiento: se ignora.
  }
}

// sessionStorage: dura lo que la pestaña. Mismas precauciones que localStorage.
export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value)
  } catch {
    // Sin almacenamiento: se ignora.
  }
}

export function removeSession(key: string): void {
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    // Sin almacenamiento: se ignora.
  }
}

export function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Sin almacenamiento: se ignora.
  }
}
