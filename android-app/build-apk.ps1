$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$AndroidDir = $PSScriptRoot
$BuildDir = Join-Path $AndroidDir "build"
$OutApkDir = Join-Path $Root "apk"
$FinalApk = Join-Path $OutApkDir "JOBORA.apk"

$JdkBin = "C:\Program Files\Android\Android Studio\jbr\bin"
$SdkDir = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$BuildTools = Join-Path $SdkDir "build-tools\36.0.0"
$AndroidJar = Join-Path $SdkDir "platforms\android-36\android.jar"

$Javac = Join-Path $JdkBin "javac.exe"
$Keytool = Join-Path $JdkBin "keytool.exe"
$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$Zipalign = Join-Path $BuildTools "zipalign.exe"
$Apksigner = Join-Path $BuildTools "apksigner.bat"

# Clean build directory
if (Test-Path $BuildDir) { Remove-Item -Recurse -Force $BuildDir }
New-Item -ItemType Directory -Force -Path $BuildDir, "$BuildDir\compiled-res", "$BuildDir\gen", "$BuildDir\classes", "$BuildDir\dex", "$BuildDir\assets\www\css", "$BuildDir\assets\www\js", $OutApkDir | Out-Null

# 1. Copy latest JOBORA web assets into assets/www/
Copy-Item -Force (Join-Path $Root "index.html") "$BuildDir\assets\www\index.html"
if (Test-Path (Join-Path $Root "manifest.json")) {
  Copy-Item -Force (Join-Path $Root "manifest.json") "$BuildDir\assets\www\manifest.json"
}
Copy-Item -Force (Join-Path $Root "css\styles.css") "$BuildDir\assets\www\css\styles.css"
Copy-Item -Force (Join-Path $Root "js\*.js") "$BuildDir\assets\www\js\"
if (Test-Path (Join-Path $Root "assets")) {
  Copy-Item -Recurse -Force (Join-Path $Root "assets") "$BuildDir\assets\www\assets"
}

# 2. Compile Android resources with aapt2
Write-Host "[1/6] Compiling Android resources..."
& $Aapt2 compile --dir "$AndroidDir\res" -o "$BuildDir\compiled-res\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

# 3. Link manifest, resources, and web assets into unsigned APK
Write-Host "[2/6] Linking APK and bundling web assets..."
& $Aapt2 link `
  -I $AndroidJar `
  --manifest "$AndroidDir\AndroidManifest.xml" `
  -R "$BuildDir\compiled-res\res.zip" `
  --java "$BuildDir\gen" `
  --auto-add-overlay `
  -o "$BuildDir\unsigned.apk"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

# 4. Compile Java sources (R.java + MainActivity.java)
Write-Host "[3/6] Compiling Java sources..."
$JavaSources = Get-ChildItem -Recurse -Filter "*.java" -Path "$BuildDir\gen", "$AndroidDir\src" | Select-Object -ExpandProperty FullName
& $Javac -source 1.8 -target 1.8 -bootclasspath $AndroidJar -classpath $AndroidJar -d "$BuildDir\classes" $JavaSources
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

# 5. Convert bytecode to classes.dex using d8
Write-Host "[4/6] Converting bytecode to DEX..."
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:PATH = "$JdkBin;$env:PATH"
$ClassFiles = Get-ChildItem -Recurse -Filter "*.class" -Path "$BuildDir\classes" | Select-Object -ExpandProperty FullName
& $D8 --lib $AndroidJar --min-api 24 --output "$BuildDir\dex" $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

# Add classes.dex and web assets with POSIX forward-slash paths (required by Android AssetManager)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Zip = [System.IO.Compression.ZipFile]::Open("$BuildDir\unsigned.apk", [System.IO.Compression.ZipArchiveMode]::Update)
$DexEntry = $Zip.CreateEntry("classes.dex", [System.IO.Compression.CompressionLevel]::Optimal)
$DexStream = $DexEntry.Open()
$DexBytes = [System.IO.File]::ReadAllBytes("$BuildDir\dex\classes.dex")
$DexStream.Write($DexBytes, 0, $DexBytes.Length)
$DexStream.Close()

$AssetsRoot = (Resolve-Path "$BuildDir\assets").Path
$AssetFiles = Get-ChildItem -Recurse -File -Path $AssetsRoot
foreach ($File in $AssetFiles) {
  $RelPath = $File.FullName.Substring($AssetsRoot.Length + 1).Replace('\', '/')
  $EntryName = "assets/$RelPath"
  $Entry = $Zip.CreateEntry($EntryName, [System.IO.Compression.CompressionLevel]::Optimal)
  $Stream = $Entry.Open()
  $Bytes = [System.IO.File]::ReadAllBytes($File.FullName)
  $Stream.Write($Bytes, 0, $Bytes.Length)
  $Stream.Close()
}
$Zip.Dispose()

# 6. Align APK with zipalign
Write-Host "[5/6] Aligning APK..."
& $Zipalign -f 4 "$BuildDir\unsigned.apk" "$BuildDir\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

# 7. Sign APK (generate keystore once if missing)
Write-Host "[6/6] Signing JOBORA.apk..."
$Keystore = Join-Path $BuildDir "jobora-debug.keystore"
& $Keytool -genkeypair -v `
  -keystore $Keystore `
  -alias jobora `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000 `
  -storepass jobora123 `
  -keypass jobora123 `
  -dname "CN=JOBORA, OU=Mobile, O=JOBORA Inc, L=Coimbatore, ST=TN, C=IN" | Out-Null

& $Apksigner sign `
  --ks $Keystore `
  --ks-key-alias jobora `
  --ks-pass pass:jobora123 `
  --key-pass pass:jobora123 `
  --out $FinalApk `
  "$BuildDir\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $Apksigner verify --print-certs $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$SizeKB = [math]::Round((Get-Item $FinalApk).Length / 1KB, 1)
Write-Host "`nSUCCESS: Built signed APK -> $FinalApk ($SizeKB KB)"
