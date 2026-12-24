import React, { useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, X, AlertCircle } from 'lucide-react';
import { decodeQrFromFile, decodeQrFromVideo } from '../lib/qr';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (data: string) => void;
  title?: string;
}

export function QrScannerModal({
  open,
  onClose,
  onDetected,
  title = '扫描 2FA 二维码',
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraError(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('当前浏览器环境不支持调用摄像头（局域网 HTTP 访问时建议使用“上传二维码图片”）。');
        return;
      }
      try {
        setCameraError(null);
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setScanning(true);

        let lastScan = 0;
        const loop = (ts: number) => {
          if (cancelled) return;
          if (ts - lastScan >= 160 && videoRef.current && canvasRef.current) {
            lastScan = ts;
            const value = decodeQrFromVideo(videoRef.current, canvasRef.current);
            if (value) {
              stopCamera();
              onDetected(value);
              onClose();
              return;
            }
          }
          rafId = window.requestAnimationFrame(loop);
        };
        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
            setCameraError('未获得摄像头权限，请在浏览器设置中允许访问，或改用图片上传识别。');
          } else {
            setCameraError('无法打开摄像头，请改用“上传二维码图片”。');
          }
        }
      }
    };

    start();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      stopCamera();
    };
  }, [open, onClose, onDetected]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const value = await decodeQrFromFile(file);
      if (value) {
        stopCamera();
        onDetected(value);
        onClose();
      } else {
        setCameraError('未能从这张图片中识别到有效的二维码，请尝试更清晰或裁剪后的截图。');
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : '图片识别失败');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-modal-in w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
            <Camera className="h-4 w-4 text-[var(--accent)]" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            aria-label="关闭扫码"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative aspect-square w-full max-w-[320px] mx-auto rounded-2xl overflow-hidden bg-slate-950 border border-[var(--border)]">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            {scanning && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-52 w-52 rounded-2xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(15,23,42,0.42)]" />
              </div>
            )}
            {!scanning && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 text-sm gap-2 px-6 text-center">
                <Camera className="h-8 w-8 opacity-60" />
                <span>正在启动摄像头...</span>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] px-3.5 py-2.5 text-xs leading-relaxed">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          <p className="text-center text-xs text-[var(--text-muted)]">
            支持标准 otpauth:// 二维码以及 Google Authenticator 导出的批量迁移码
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-sm font-medium transition-colors"
          >
            <ImageUp className="h-4 w-4" />
            <span>从相册 / 本地图片识别二维码</span>
          </button>
        </div>
      </div>
    </div>
  );
}
