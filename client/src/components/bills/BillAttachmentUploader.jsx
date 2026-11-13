import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  FileText,
  Image as ImageIcon,
  X,
  Eye,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import api from '../../lib/api';
import Button from '../ui/Button';
import Badge from '../ui/Badge';
import Spinner from '../ui/Spinner';

export default function BillAttachmentUploader({
  attachment = null,
  onAttachmentChange,
  onViewAttachment,
  disabled = false,
  className = '',
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef(null);

  const formatFileSize = (bytes) => {
    if (!bytes || isNaN(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleFileSelected = async (file) => {
    if (!file) return;

    // Validate type
    const allowedTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'application/pdf',
    ];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setUploadError('Only PNG, JPG, JPEG, WEBP images and PDF documents are allowed.');
      return;
    }

    // Validate size (15MB)
    if (file.size > 15 * 1024 * 1024) {
      setUploadError('File size exceeds the 15MB limit.');
      return;
    }

    setUploadError('');
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await api.post('/sales/upload-bill', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      if (res.data?.success && res.data?.data) {
        onAttachmentChange(res.data.data);
      } else {
        throw new Error(res.data?.message || 'Failed to upload bill attachment');
      }
    } catch (err) {
      const msg =
        err.response?.data?.message || err.message || 'Error uploading file to VaisBucket';
      setUploadError(msg);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    if (disabled || isUploading) return;
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      handleFileSelected(files[0]);
    }
  };

  const handleRemove = (e) => {
    e.stopPropagation();
    onAttachmentChange(null);
  };

  const isPdf =
    attachment?.mimeType === 'application/pdf' ||
    attachment?.fileName?.toLowerCase().endsWith('.pdf');

  return (
    <div className={`space-y-2 ${className}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/jpg,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) {
            handleFileSelected(e.target.files[0]);
          }
        }}
        disabled={disabled || isUploading}
      />

      {/* If an attachment is present */}
      {attachment && attachment.fileUrl ? (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 bg-white shadow-sm hover:border-slate-300 transition">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Thumbnail or File Icon */}
            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-100 border border-slate-200/80 flex-shrink-0 overflow-hidden">
              {isPdf ? (
                <FileText className="h-6 w-6 text-red-600" />
              ) : (
                <img
                  src={attachment.fileUrl}
                  alt={attachment.fileName || 'Bill'}
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    e.target.style.display = 'none';
                    e.target.parentNode.innerHTML = '<span class="text-xs text-muted">IMG</span>';
                  }}
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs font-semibold text-text truncate max-w-xs">
                  {attachment.fileName || 'Original Bill Document'}
                </p>
                <Badge variant={isPdf ? 'danger' : 'info'} size="sm" className="text-[10px] uppercase font-bold">
                  {isPdf ? 'PDF' : 'Image'}
                </Badge>
              </div>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted">
                {attachment.size > 0 && <span>{formatFileSize(attachment.size)}</span>}
                <span className="text-emerald-600 flex items-center gap-0.5 font-medium">
                  <CheckCircle2 className="h-3 w-3" />
                  Stored on VaisBucket
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
            {onViewAttachment && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onViewAttachment(attachment)}
                className="gap-1 text-xs"
                title="View document preview"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>View</span>
              </Button>
            )}

            {!disabled && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-1 text-xs text-muted hover:text-text"
                  title="Replace file"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Replace</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRemove}
                  className="h-8 w-8 p-0 text-slate-400 hover:text-danger hover:bg-red-50"
                  title="Remove attachment"
                >
                  <X className="h-4 w-4" />
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Upload Drag & Drop Zone */
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (!disabled && !isUploading) {
              fileInputRef.current?.click();
            }
          }}
          className={`flex flex-col items-center justify-center p-5 rounded-lg border-2 border-dashed transition cursor-pointer text-center ${
            isDragging
              ? 'border-primary bg-orange-50/50'
              : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-300'
          } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
        >
          {isUploading ? (
            <div className="flex flex-col items-center py-2 space-y-2">
              <Spinner size="md" />
              <p className="text-xs font-semibold text-slate-700">Uploading to VaisBucket...</p>
              <p className="text-[11px] text-muted">Securing document in cloud storage</p>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-1.5 py-1">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-xs border border-slate-200 text-primary">
                <UploadCloud className="h-5 w-5" />
              </div>
              <div className="text-xs font-semibold text-slate-800">
                <span className="text-primary hover:underline">Click to upload</span> or drag and drop
              </div>
              <p className="text-[11px] text-muted">
                Original Bill (PNG, JPG, WEBP, or PDF up to 15MB) • Optional
              </p>
            </div>
          )}
        </div>
      )}

      {/* Upload Error Banner */}
      {uploadError && (
        <div className="flex items-start gap-2 p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-danger">
          <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-semibold">Upload Failed: </span>
            <span>{uploadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="text-red-400 hover:text-red-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

