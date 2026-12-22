export interface WeappImageRaster {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface WeappRasterLoader {
  loadRaster: (
    sourcePath: string,
    width: number,
    height: number,
    options?: { smoothing: boolean }
  ) => Promise<WeappImageRaster>
}

let activeWeappRasterLoader: WeappRasterLoader | null = null

export function registerWeappRasterLoader(loader: WeappRasterLoader | null) {
  activeWeappRasterLoader = loader
  return () => {
    if (activeWeappRasterLoader === loader) activeWeappRasterLoader = null
  }
}

export function getWeappRasterLoader() {
  return activeWeappRasterLoader
}
