import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { WeddingEvent } from '../../models/event.model';

type UploadStatus = 'preparing' | 'ready' | 'uploading' | 'checking' | 'uploaded' | 'flagged' | 'failed';

interface UploadItem {
  id: string;
  originalFile: File;
  uploadFile?: File;
  previewUrl: string;
  progress: number;
  status: UploadStatus;
  error: string;
  attempts: number;
}

@Component({
  selector: 'app-selfie',
  standalone: false,
  templateUrl: './selfie.component.html',
  styleUrl: './selfie.component.css'
})
export class SelfieComponent implements OnInit, OnDestroy {
  eventId = '';
  event?: WeddingEvent;
  uploads: UploadItem[] = [];
  successMessage = '';
  loadingEvent = true;
  uploadingAll = false;

  constructor(private readonly route: ActivatedRoute) {}

  get readyCount(): number {
    return this.uploads.filter(item => item.status === 'ready').length;
  }

  ngOnInit(): void {
    this.eventId = this.route.snapshot.paramMap.get('eventId') ?? '';
    fetch(`/api/events/${encodeURIComponent(this.eventId)}`)
      .then(response => {
        if (!response.ok) throw new Error('Event not found');
        return response.json();
      })
      .then(event => this.event = event)
      .catch(() => this.successMessage = 'This wedding link is not available.')
      .finally(() => this.loadingEvent = false);
  }

  ngOnDestroy(): void {
    this.uploads.forEach(item => URL.revokeObjectURL(item.previewUrl));
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, 20);
    input.value = '';

    const newItems: UploadItem[] = files.map(file => ({
      id: this.createId(),
      originalFile: file,
      previewUrl: URL.createObjectURL(file),
      progress: 0,
      status: 'preparing' as UploadStatus,
      error: '',
      attempts: 0
    }));
    this.uploads.push(...newItems);

    await Promise.all(newItems.map(async item => {
      item.uploadFile = await this.compressImage(item.originalFile);
      if (item.uploadFile.size > 15 * 1024 * 1024) {
        item.status = 'failed';
        item.error = 'This photo is still larger than 15 MB after compression.';
      } else {
        item.status = 'ready';
      }
    }));
  }

  async uploadAll(): Promise<void> {
    const queue = this.uploads.filter(item => item.status === 'ready');
    if (!queue.length || this.uploadingAll) return;

    this.uploadingAll = true;
    this.successMessage = '';

    // Two workers keep uploads moving without overwhelming weak venue Wi-Fi.
    let nextIndex = 0;
    const worker = async (): Promise<void> => {
      while (nextIndex < queue.length) {
        const item = queue[nextIndex++];
        await this.uploadItem(item);
      }
    };
    await Promise.all([worker(), worker()]);

    const uploaded = queue.filter(item => item.status === 'uploaded').length;
    const flagged = queue.filter(item => item.status === 'flagged').length;
    const failed = queue.filter(item => item.status === 'failed').length;
    const results = [
      uploaded ? `${uploaded} uploaded` : '',
      flagged ? `${flagged} awaiting review` : '',
      failed ? `${failed} failed` : ''
    ].filter(Boolean);
    this.successMessage = results.join(' · ');
    this.uploadingAll = false;
  }

  retry(item: UploadItem): void {
    if (item.status !== 'failed') return;
    if (!item.uploadFile || item.uploadFile.size > 15 * 1024 * 1024) return;
    void this.uploadItem(item);
  }

  removePhoto(item: UploadItem): void {
    if (item.status === 'uploading' || item.status === 'checking') return;
    URL.revokeObjectURL(item.previewUrl);
    this.uploads = this.uploads.filter(candidate => candidate.id !== item.id);
  }

  clearCompleted(): void {
    const keep = this.uploads.filter(item => !['uploaded', 'flagged'].includes(item.status));
    this.uploads
      .filter(item => ['uploaded', 'flagged'].includes(item.status))
      .forEach(item => URL.revokeObjectURL(item.previewUrl));
    this.uploads = keep;
    this.successMessage = '';
  }

  statusText(item: UploadItem): string {
    const labels: Record<UploadStatus, string> = {
      preparing: 'Optimizing…',
      ready: 'Ready',
      uploading: `Uploading ${item.progress}%`,
      checking: 'Safety check…',
      uploaded: 'Added to gallery',
      flagged: 'Awaiting couple review',
      failed: item.error || 'Upload failed'
    };
    return labels[item.status];
  }

  private uploadItem(item: UploadItem): Promise<void> {
    return new Promise(resolve => {
      if (!item.uploadFile) {
        item.status = 'failed';
        item.error = 'Photo preparation failed.';
        resolve();
        return;
      }

      item.status = 'uploading';
      item.progress = 0;
      item.error = '';
      item.attempts += 1;

      const formData = new FormData();
      formData.append('image', item.uploadFile, item.uploadFile.name);

      const request = new XMLHttpRequest();
      request.open('POST', `/api/events/${encodeURIComponent(this.eventId)}/photos`);
      request.timeout = 120000;
      request.upload.onprogress = progressEvent => {
        if (!progressEvent.lengthComputable) return;
        item.progress = Math.min(100, Math.round((progressEvent.loaded / progressEvent.total) * 100));
        if (item.progress === 100) item.status = 'checking';
      };
      request.onload = () => {
        let data: { status?: string; reason?: string } = {};
        try { data = JSON.parse(request.responseText); } catch { /* handled below */ }

        if (request.status === 201 && data.status === 'success') {
          item.status = 'uploaded';
          item.progress = 100;
        } else if (request.status === 202 && data.status === 'flagged') {
          item.status = 'flagged';
          item.progress = 100;
        } else {
          item.status = 'failed';
          item.error = data.reason || 'The server could not accept this photo.';
        }
        resolve();
      };
      request.onerror = () => {
        item.status = 'failed';
        item.error = 'Connection lost. Tap retry when you are online.';
        resolve();
      };
      request.ontimeout = () => {
        item.status = 'failed';
        item.error = 'Upload timed out. Tap retry to try again.';
        resolve();
      };
      request.send(formData);
    });
  }

  private async compressImage(file: File): Promise<File> {
    try {
      const bitmap = await createImageBitmap(file);
      const maxDimension = 2400;
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return file;
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();

      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
      if (!blob || blob.size >= file.size) return file;
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'wedding-photo';
      return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified });
    } catch {
      // Formats unsupported by canvas are uploaded unchanged and still validated by the server.
      return file;
    }
  }

  private createId(): string {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
  }
}
