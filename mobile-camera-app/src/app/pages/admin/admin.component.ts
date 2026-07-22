import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { WeddingEvent } from '../../models/event.model';

interface SlideshowSettings {
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  intervalSeconds: number;
  orderMode: 'newest' | 'random' | 'most-reacted';
  showQr: boolean;
}

interface AdminEvent extends WeddingEvent {
  photoCount: number;
  slideshow: SlideshowSettings;
}

type PhotoStatus = 'processing' | 'approved' | 'flagged' | 'hidden' | 'deleted';

interface AdminPhoto {
  id: string;
  originalName: string;
  status: PhotoStatus;
  createdAt: string;
  url: string;
  displayUrl?: string;
  updating?: boolean;
}

@Component({
  selector: 'app-admin',
  standalone: false,
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css'
})
export class AdminComponent implements OnInit {
  eventId = '';
  event?: AdminEvent;
  photos: AdminPhoto[] = [];
  token = '';
  loading = true;
  saving = false;
  message = '';
  accessDenied = false;
  loadingPhotos = false;
  savingSlideshow = false;
  uploadingBackground = false;
  downloadingZip = false;

  get guestUrl(): string {
    return typeof window === 'undefined' ? `/event/${this.eventId}` : `${window.location.origin}/event/${this.eventId}`;
  }

  get slideshowUrl(): string {
    return `/event/${this.eventId}/slideshow`;
  }

  get qrUrl(): string {
    return `/api/events/${encodeURIComponent(this.eventId)}/qr`;
  }

  constructor(private readonly route: ActivatedRoute) {}

  ngOnInit(): void {
    this.eventId = this.route.snapshot.paramMap.get('eventId') ?? '';
    const tokenFromLink = this.route.snapshot.queryParamMap.get('token') ?? '';
    const storageKey = `wedding-admin:${this.eventId}`;

    if (typeof window !== 'undefined') {
      if (tokenFromLink) {
        window.sessionStorage.setItem(storageKey, tokenFromLink);
        window.history.replaceState({}, '', `/admin/event/${encodeURIComponent(this.eventId)}`);
      }
      this.token = tokenFromLink || window.sessionStorage.getItem(storageKey) || '';
    }

    this.loadEvent();
  }

  save(): void {
    if (!this.event || this.saving) return;
    this.saving = true;
    this.message = '';

    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        coupleNames: this.event.coupleNames,
        welcomeMessage: this.event.welcomeMessage,
        backgroundImageUrl: this.event.backgroundImageUrl,
        accentColor: this.event.accentColor
      })
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save changes.');
        return data;
      })
      .then(event => {
        this.event = event;
        this.message = 'Changes saved.';
      })
      .catch(error => this.message = error.message)
      .finally(() => this.saving = false);
  }

  saveSlideshow(): void {
    if (!this.event || this.savingSlideshow) return;
    this.savingSlideshow = true;
    const settings = this.event.slideshow;

    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}/slideshow`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...settings,
        startsAt: settings.startsAt ? new Date(settings.startsAt).toISOString() : null,
        endsAt: settings.endsAt ? new Date(settings.endsAt).toISOString() : null
      })
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not save slideshow.');
        return data as SlideshowSettings;
      })
      .then(saved => {
        if (!this.event) return;
        this.event.slideshow = {
          ...saved,
          startsAt: this.toLocalDateTime(saved.startsAt),
          endsAt: this.toLocalDateTime(saved.endsAt)
        };
        this.message = 'Slideshow settings saved.';
      })
      .catch(error => this.message = error.message)
      .finally(() => this.savingSlideshow = false);
  }

  copyGuestLink(): void {
    void navigator.clipboard.writeText(this.guestUrl)
      .then(() => this.message = 'Guest link copied.')
      .catch(() => this.message = 'Copy failed. Select the address manually.');
  }

  uploadBackground(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.event) return;

    this.uploadingBackground = true;
    const formData = new FormData();
    formData.append('background', file);
    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}/background`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${this.token}` },
      body: formData
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not upload background.');
        return data as AdminEvent;
      })
      .then(updated => {
        if (this.event) this.event.backgroundImageUrl = updated.backgroundImageUrl;
        this.message = 'Background uploaded. Save any other appearance changes when ready.';
      })
      .catch(error => this.message = error.message)
      .finally(() => this.uploadingBackground = false);
  }

  downloadZip(): void {
    if (this.downloadingZip) return;
    this.downloadingZip = true;
    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}/photos.zip`, {
      headers: { 'Authorization': `Bearer ${this.token}` }
    })
      .then(response => {
        if (!response.ok) throw new Error('Could not prepare the ZIP download.');
        return response.blob();
      })
      .then(blob => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${this.eventId}-photos.zip`;
        link.click();
        URL.revokeObjectURL(url);
      })
      .catch(error => this.message = error.message)
      .finally(() => this.downloadingZip = false);
  }

  changePhotoStatus(photo: AdminPhoto, status: PhotoStatus): void {
    if (photo.updating) return;
    photo.updating = true;

    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}/photos/${encodeURIComponent(photo.id)}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ status })
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not update photo.');
        return data;
      })
      .then(updated => {
        photo.status = updated.status;
        if (this.event) {
          this.event.photoCount = this.photos.filter(item => item.status !== 'deleted').length;
        }
      })
      .catch(error => this.message = error.message)
      .finally(() => photo.updating = false);
  }

  statusLabel(status: PhotoStatus): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  private loadEvent(): void {
    if (!this.token) {
      this.accessDenied = true;
      this.loading = false;
      return;
    }

    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}`, {
      headers: { 'Authorization': `Bearer ${this.token}` }
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load event.');
        return data;
      })
      .then(event => {
        event.slideshow.startsAt = this.toLocalDateTime(event.slideshow.startsAt);
        event.slideshow.endsAt = this.toLocalDateTime(event.slideshow.endsAt);
        this.event = event;
        this.loadPhotos();
      })
      .catch(error => {
        this.accessDenied = true;
        this.message = error.message;
      })
      .finally(() => this.loading = false);
  }

  private loadPhotos(): void {
    this.loadingPhotos = true;
    fetch(`/api/admin/events/${encodeURIComponent(this.eventId)}/photos`, {
      headers: { 'Authorization': `Bearer ${this.token}` }
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load photos.');
        return data as AdminPhoto[];
      })
      .then(async photos => {
        this.photos = photos;
        await Promise.all(photos.map(async photo => {
          const response = await fetch(photo.url, {
            headers: { 'Authorization': `Bearer ${this.token}` }
          });
          if (response.ok) photo.displayUrl = URL.createObjectURL(await response.blob());
        }));
      })
      .catch(error => this.message = error.message)
      .finally(() => this.loadingPhotos = false);
  }

  private toLocalDateTime(value: string | null): string | null {
    if (!value) return null;
    const date = new Date(value);
    const localTime = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localTime.toISOString().slice(0, 16);
  }
}
