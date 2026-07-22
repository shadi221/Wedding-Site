import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { WeddingEvent } from '../../models/event.model';

interface SlidePhoto {
  id: string;
  url: string;
  createdAt: string;
  reactions: Record<string, number>;
}

interface SlideshowSettings {
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  intervalSeconds: number;
  orderMode: 'newest' | 'random' | 'most-reacted';
  showQr: boolean;
}

@Component({
  selector: 'app-slideshow',
  standalone: false,
  templateUrl: './slideshow.component.html',
  styleUrl: './slideshow.component.css'
})
export class SlideshowComponent implements OnInit, OnDestroy {
  eventId = '';
  event?: WeddingEvent;
  settings?: SlideshowSettings;
  photos: SlidePhoto[] = [];
  currentIndex = 0;
  loading = true;
  errorMessage = '';
  private refreshTimer?: number;
  private slideTimer?: number;

  constructor(private readonly route: ActivatedRoute) {}

  get currentPhoto(): SlidePhoto | undefined { return this.photos[this.currentIndex]; }
  get qrUrl(): string { return `/api/events/${encodeURIComponent(this.eventId)}/qr`; }

  get isActive(): boolean {
    if (!this.settings?.enabled) return false;
    const now = Date.now();
    if (this.settings.startsAt && now < new Date(this.settings.startsAt).getTime()) return false;
    if (this.settings.endsAt && now > new Date(this.settings.endsAt).getTime()) return false;
    return true;
  }

  get waitingMessage(): string {
    if (!this.settings?.enabled) return 'The live slideshow is not enabled yet.';
    if (this.settings.startsAt && Date.now() < new Date(this.settings.startsAt).getTime()) {
      return `The live gallery begins at ${new Date(this.settings.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
    }
    if (this.settings.endsAt && Date.now() > new Date(this.settings.endsAt).getTime()) return 'The live slideshow has finished. Thank you for sharing!';
    if (!this.photos.length) return 'Photos will appear here as guests share them.';
    return '';
  }

  ngOnInit(): void {
    this.eventId = this.route.snapshot.paramMap.get('eventId') ?? '';
    void this.refresh();
    if (typeof window !== 'undefined') {
      this.refreshTimer = window.setInterval(() => void this.refresh(), 10000);
    }
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) window.clearInterval(this.refreshTimer);
    if (this.slideTimer) window.clearInterval(this.slideTimer);
  }

  totalReactions(photo: SlidePhoto): number {
    return Object.values(photo.reactions).reduce((sum, count) => sum + count, 0);
  }

  private async refresh(): Promise<void> {
    try {
      const [eventResponse, settingsResponse, photosResponse] = await Promise.all([
        fetch(`/api/events/${encodeURIComponent(this.eventId)}`),
        fetch(`/api/events/${encodeURIComponent(this.eventId)}/slideshow`),
        fetch(`/api/events/${encodeURIComponent(this.eventId)}/photos?limit=50&offset=0`)
      ]);
      if (!eventResponse.ok || !settingsResponse.ok || !photosResponse.ok) throw new Error('Slideshow unavailable');

      this.event = await eventResponse.json();
      this.settings = await settingsResponse.json();
      this.photos = this.orderPhotos(await photosResponse.json());
      if (this.currentIndex >= this.photos.length) this.currentIndex = 0;
      this.restartSlideTimer();
      this.errorMessage = '';
    } catch {
      this.errorMessage = 'The slideshow could not connect. It will retry automatically.';
    } finally {
      this.loading = false;
    }
  }

  private restartSlideTimer(): void {
    if (typeof window === 'undefined') return;
    if (this.slideTimer) window.clearInterval(this.slideTimer);
    const seconds = this.settings?.intervalSeconds ?? 8;
    this.slideTimer = window.setInterval(() => {
      if (this.isActive && this.photos.length > 1) this.currentIndex = (this.currentIndex + 1) % this.photos.length;
    }, seconds * 1000);
  }

  private orderPhotos(photos: SlidePhoto[]): SlidePhoto[] {
    if (this.settings?.orderMode === 'random') return [...photos].sort(() => Math.random() - .5);
    if (this.settings?.orderMode === 'most-reacted') {
      return [...photos].sort((a, b) => this.totalReactions(b) - this.totalReactions(a));
    }
    return photos;
  }
}
