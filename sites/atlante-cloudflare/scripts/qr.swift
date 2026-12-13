import Foundation
import CoreImage
import AppKit
import Vision
let text=CommandLine.arguments[1]
let dest=CommandLine.arguments[2]
let code=CIFilter(name:"CIQRCodeGenerator")!
code.setValue(Data(text.utf8),forKey:"inputMessage")
code.setValue("Q",forKey:"inputCorrectionLevel")
let raw=code.outputImage!
let canvas=CIImage(color:CIColor.white).cropped(to:raw.extent.insetBy(dx:-5,dy:-5))
let big=raw.composited(over:canvas).transformed(by:CGAffineTransform(scaleX:16,y:16))
let context=CIContext()
let image=context.createCGImage(big,from:big.extent)!
let png=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:])!
try png.write(to:URL(fileURLWithPath:dest))
let req=VNDetectBarcodesRequest()
try VNImageRequestHandler(cgImage:image,options:[:]).perform([req])
guard req.results?.first?.payloadStringValue==text else{fatalError("QR non corrispondente")}
print("QR verificato",image.width)
