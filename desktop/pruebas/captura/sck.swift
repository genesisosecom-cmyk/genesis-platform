import ScreenCaptureKit
import AppKit
let sem = DispatchSemaphore(value: 0)
Task {
  do {
    let c = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    let f = SCContentFilter(display: c.displays[0], excludingWindows: [])
    let k = SCStreamConfiguration(); k.width = 800; k.height = 600
    let img = try await SCScreenshotManager.captureImage(contentFilter: f, configuration: k)
    let rep = NSBitmapImageRep(cgImage: img)
    var n = 0
    for y in 0..<img.height { for x in 0..<img.width { if let p = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB), p.redComponent > 0.67, p.greenComponent < 0.47, p.blueComponent > 0.43 { n += 1 } } }
    print("SCK \(Double(n) / Double(img.width * img.height))")
  } catch { print("SCK error \(error)") }
  sem.signal()
}
sem.wait()
