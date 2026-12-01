$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$faceType = [Windows.Media.FaceAnalysis.FaceDetector, Windows.Media.FaceAnalysis, ContentType=WindowsRuntime]
$detectedType = [Windows.Media.FaceAnalysis.DetectedFace, Windows.Media.FaceAnalysis, ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$pixelFormat = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
if (!$faceType::IsSupported) { throw 'Detecção facial indisponível neste Windows.' }

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$create = $asTask.MakeGenericMethod($faceType).Invoke($null, @($faceType::CreateAsync()))
$detector = $create.GetAwaiter().GetResult()
$listType = [System.Collections.Generic.IList`1].MakeGenericType($detectedType)
$detect = $asTask.MakeGenericMethod($listType)
$width = [int]$env:CUT_CLIP_FRAME_WIDTH
$height = [int]$env:CUT_CLIP_FRAME_HEIGHT
$bitmap = $bitmapType::new($pixelFormat::Gray8, $width, $height)
$pixels = New-Object byte[] ($width * $height)
$inputFile = [IO.File]::OpenRead($env:CUT_CLIP_FRAME_FILE)
try {
    for ($index = 0; $inputFile.Position -lt $inputFile.Length; $index++) {
        $count = 0
        while ($count -lt $pixels.Length) {
            $read = $inputFile.Read($pixels, $count, $pixels.Length - $count)
            if ($read -eq 0) { throw 'Quadro de vídeo incompleto.' }
            $count += $read
        }
        $bitmap.CopyFromBuffer([System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($pixels))
        $task = $detect.Invoke($null, @($detector.DetectFacesAsync($bitmap)))
        foreach ($face in $task.GetAwaiter().GetResult()) {
            $box = $face.FaceBox
            [Console]::WriteLine('{0} {1} {2} {3} {4}', $index, $box.X, $box.Y, $box.Width, $box.Height)
        }
    }
} finally {
    $inputFile.Dispose()
    $bitmap.Dispose()
}
