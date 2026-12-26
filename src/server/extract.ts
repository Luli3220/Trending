import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {parse} from '../data/pdf.ts'
import {AppError} from './error.ts'

// 使用系统离线 OCR。命令固定，图像仅经标准输入传入，不把用户文件名或正文拼进脚本。
const script=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation'+[char]96+'1' } | Select-Object -First 1
function Wait-WinRtResult($Operation,$ResultType) {
  $task=$method.MakeGenericMethod($ResultType).Invoke($null,@($Operation))
  $task.GetAwaiter().GetResult()
}
$stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$writer=[Windows.Storage.Streams.DataWriter]::new($stream)
$writer.WriteBytes([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$null=Wait-WinRtResult $writer.StoreAsync() ([uint32])
$stream.Seek(0)
$decoder=Wait-WinRtResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
if ($decoder.PixelWidth*$decoder.PixelHeight -gt 16000000) {throw 'Image too large'}
$bitmap=Wait-WinRtResult ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$result=Wait-WinRtResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$result.Lines | ForEach-Object { $_.Text }
`
function localOCR(base64:string) {
  return new Promise<string>(resolve=>{
    if(process.platform!=='win32')return resolve('')
    const exe=join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
    const child=execFile(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
      {timeout:20000,windowsHide:true},(err,output)=>resolve(err?'':output))
    child.stdin?.on('error',()=>{}).end(base64)
  })
}
export async function extract(body:Record<string,unknown>){
  const {data}=body
  if(typeof data!=='string'||data.length>3900000||!/^[a-z0-9+/]+=*$/i.test(data))throw new AppError(400,'附件过大或数据无效')
  const bytes=Buffer.from(data,'base64')
  let content='',note=''
  if(bytes.subarray(0,5).toString()==='%PDF-'){
    const doc=await parse(bytes,AbortSignal.timeout(18000))
    if(doc){
      content=doc.pages.map((p,i)=>'【第 '+(i+1)+' 页】\n'+p).join('\n\n')
      if(!doc.pages.join('').trim())content=''
      note='已提取前 '+doc.pages.length+' 页，共 '+doc.total+' 页。仅含文本层。'
    }
  }else if(bytes.subarray(0,4).toString('hex')==='89504e47'||bytes.subarray(0,3).toString('hex')==='ffd8ff'){
    content=await localOCR(data)
    note='本机识别，请核对数字和单位。'
  }
  if(!content.trim())throw new AppError(422,'没有识别到文字。请使用带文本层的 PDF、较清晰的截图或粘贴原文。')
  return {content:content.slice(0,80000),note:note+(content.length>80000?'仅保留前 8 万字。':'')}
}
