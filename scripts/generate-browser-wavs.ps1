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
    [int]$TrailingSilenceMs = 500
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
}

New-Pcm16kWav -Text "YouTube pe lofi search karke pehla video chalao" -OutPath (Join-Path $OutDir "a_youtube_lofi.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Open Wikipedia, search Newton's laws of motion, read the page, and tell me the first section briefly" -OutPath (Join-Path $OutDir "b_wikipedia_newton.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Open github dot com slash EthicalMaster slash zyp, read the page, and summarize the README briefly" -OutPath (Join-Path $OutDir "c_github_zyp.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Fill the Name field with Aarav, fill the Email field with aarav at example dot com, and click Submit" -OutPath (Join-Path $OutDir "d_local_form.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Explain Newton's three laws of motion in ten detailed sentences" -OutPath (Join-Path $OutDir "e_long_task.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "ruko" -OutPath (Join-Path $OutDir "e_ruko.wav") -TrailingSilenceMs 500
New-Pcm16kWav -Text "Say ok ready" -OutPath (Join-Path $OutDir "e_ready.wav") -TrailingSilenceMs 500
