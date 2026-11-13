import React, { useState } from 'react';
import {
  ExternalLink,
  Download,
  X,
  FileText,
  ZoomIn,
  ZoomOut,
  RotateCw,
} from 'lucide-react';
import Button from '../ui/Button';
import Badge from '../ui/Badge';

export default function BillAttachmentModal({
  isOpen,
  onClose,
  attachment,
  invoiceNo = '',
}) {
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotation, setRotation] = useState(0);

  if (!isOpen || !attachment || !attachment.fileUrl) return null;

  const isPdf =
    attachment.mimeType === 'application/pdf' ||
    attachment.fileName?.toLowerCase().endsWith('.pdf');

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = attachment.fileUrl;
    link.download = attachment.fileName || `Invoice-${invoiceNo}-Original-Bill`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenNewTab = () => {
    window.open(attachment.fileUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/80 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative flex flex-col w-full max-w-4xl h-[90vh] max-h-[850px] rounded-xl bg-surface border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-slate-50/80 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 pr-4">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white border border-slate-200 text-primary flex-shrink-0 shadow-xs">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-text truncate">
                  {attachment.fileName || `Original Bill Document`}
                </h3>
                <Badge variant={isPdf ? 'danger' : 'info'} size="sm" className="text-[10px] uppercase font-bold">
                  {isPdf ? 'PDF' : 'IMAGE'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted truncate">
                {invoiceNo ? `Attached to Past Bill #${invoiceNo} • ` : ''}
                Stored on VaisBucket
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Image zoom controls */}
            {!isPdf && (
              <div className="hidden sm:flex items-center gap-1 border-r border-slate-200 pr-2 mr-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                  className="h-8 w-8 p-0"
                  title="Zoom Out"
                >
                  <ZoomOut className="h-4 w-4" />
                </Button>
                <span className="text-[11px] font-mono text-muted w-10 text-center">
                  {zoomLevel}%
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                  className="h-8 w-8 p-0"
                  title="Zoom In"
                >
                  <ZoomIn className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="h-8 w-8 p-0"
                  title="Rotate 90deg"
                >
                  <RotateCw className="h-4 w-4" />
                </Button>
              </div>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleOpenNewTab}
              className="gap-1.5 text-xs hidden sm:flex"
              title="Open full view in new tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Tab</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleDownload}
              className="gap-1.5 text-xs"
              title="Download original file"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="h-8 w-8 p-0 text-slate-400 hover:text-text rounded-full"
              title="Close viewer"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="flex-1 bg-slate-900/90 overflow-auto flex items-center justify-center p-4 relative select-none">
          {isPdf ? (
            <iframe
              src={attachment.fileUrl}
              title={attachment.fileName || 'PDF Document'}
              className="w-full h-full rounded border-0 bg-white shadow-md"
            />
          ) : (
            <div className="flex items-center justify-center min-h-full min-w-full overflow-auto p-4">
              <img
                src={attachment.fileUrl}
                alt={attachment.fileName || 'Attached Bill'}
                style={{
                  transform: `scale(${zoomLevel / 100}) rotate(${rotation}deg)`,
                  transition: 'transform 0.15s ease-out',
                }}
                className="max-h-[75vh] max-w-full object-contain rounded shadow-lg bg-white"
              />
            </div>
          )}
        </div>

        {/* Footer info bar */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 bg-white text-xs text-muted">
          <span>Source: VaisBucket Storage</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleOpenNewTab}
              className="text-primary hover:underline flex items-center gap-1 font-medium"
            >
              <span>View full resolution</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

