param(
  [Parameter(Mandatory = $true)]
  [string]$OutDir
)

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Add-Type -AssemblyName System.Speech

function New-Pcm16kWav {
  param(
    [string]$Text,
    [string]$OutPath,
    [int]$TrailingSilenceMs = 4500
  )
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
    16000,
    [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono
  )
  $tmpRaw = "$OutPath.tmp.wav"
  $synth.Rate = 1
  $synth.SetOutputToWaveFile($tmpRaw, $fmt)
  $synth.Speak($Text)
  $synth.SetOutputToNull()
  $synth.Dispose()

  # Append pure silence bytes to the WAV data chunk and fix header sizes
  $bytes = [System.IO.File]::ReadAllBytes($tmpRaw)
  $silenceBytes = [int](16000 * 2 * ($TrailingSilenceMs / 1000.0))
  $combined = New-Object byte[] ($bytes.Length + $silenceBytes)
  [Array]::Copy($bytes, 0, $combined, 0, $bytes.Length)

  $newRiffSize = $combined.Length - 8
  $dataOffset = 40
  for ($i = 12; $i -lt [Math]::Min(128, $combined.Length - 4); $i++) {
    if ($combined[$i] -eq 0x64 -and $combined[$i+1] -eq 0x61 -and $combined[$i+2] -eq 0x74 -and $combined[$i+3] -eq 0x61) {
      $dataOffset = $i + 4
      break
    }
  }
  $newDataSize = $combined.Length - ($dataOffset + 4)
  [Array]::Copy([BitConverter]::GetBytes([int]$newRiffSize), 0, $combined, 4, 4)
  [Array]::Copy([BitConverter]::GetBytes([int]$newDataSize), 0, $combined, $dataOffset, 4)

  [System.IO.File]::WriteAllBytes($OutPath, $combined)
  Remove-Item -Force $tmpRaw -ErrorAction SilentlyContinue
  $speechMs = [Math]::Round((($bytes.Length - ($dataOffset + 4)) / 32000.0) * 1000)
  Write-Output "$OutPath speechMs=$speechMs totalBytes=$($combined.Length)"
}

New-Pcm16kWav -Text "Open notepad" -OutPath (Join-Path $OutDir "01_open_notepad.wav") -TrailingSilenceMs 5000
New-Pcm16kWav -Text "Open youtube" -OutPath (Join-Path $OutDir "02_open_youtube.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Python mein hangman game banao" -OutPath (Join-Path $OutDir "03_hangman.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Isme score add karo" -OutPath (Join-Path $OutDir "04_add_score.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Explain how gravity works in five detailed sentences" -OutPath (Join-Path $OutDir "05_long_explain.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Say ok ready" -OutPath (Join-Path $OutDir "06_ready.wav") -TrailingSilenceMs 500
