# Package the original white client logo at each platform's required icon size.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$logo = [Drawing.Image]::FromFile((Join-Path $root 'assets/logo-white.png'))
function Write-InventoryIcon([int]$size, [string]$file, [double]$fraction) {
    $target = Join-Path $root $file
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
    $bitmap = [Drawing.Bitmap]::new($size,$size,[Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([Drawing.Color]::FromArgb(174,38,30))
        $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $w = [int]($fraction*$size)
        $h = [int]($w*$logo.Height/$logo.Width)
        $graphics.DrawImage($logo,[int](($size-$w)/2),[int](($size-$h)/2),$w,$h)
        $bitmap.Save($target,[Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}
try {
    foreach ($size in 180,192,512) { Write-InventoryIcon $size "inventory/web/icons/dosi-$size.png" 0.80 }
    Write-InventoryIcon 1024 'mobile/ios/DosiInventory/Assets.xcassets/AppIcon.appiconset/AppIcon.png' 0.80
    Write-InventoryIcon 432 'mobile/android/app/src/main/res/drawable-xxxhdpi/brand.png' 0.55
} finally { $logo.Dispose() }
