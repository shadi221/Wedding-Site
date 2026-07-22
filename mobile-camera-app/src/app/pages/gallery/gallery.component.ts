import { Component, HostListener, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { WeddingEvent } from '../../models/event.model';

interface GalleryPhoto {
  id: string;
  url: string;
  createdAt: string;
  reactions: Record<string, number>;
  reacting?: boolean;
}

@Component({
  selector: 'app-gallery',
  standalone: false,
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.css'
})
export class GalleryComponent implements OnInit {
  eventId = '';
  event?: WeddingEvent;
  photos: GalleryPhoto[] = [];
  offset = 0;
  readonly limit = 12;
  loading = false;
  allLoaded = false;
  selectedPhoto: GalleryPhoto | null = null;
  errorMessage = '';

  constructor(private readonly route: ActivatedRoute) {}

  ngOnInit(): void {
    this.eventId = this.route.snapshot.paramMap.get('eventId') ?? '';
    this.loadEvent();
    this.loadImages();
  }

  @HostListener('window:scroll')
  onScroll(): void {
    const nearBottom = window.innerHeight + window.scrollY >= document.body.offsetHeight - 100;
    if (nearBottom && !this.loading && !this.allLoaded) this.loadImages();
  }

  openImage(photo: GalleryPhoto): void { this.selectedPhoto = photo; }
  closeImage(): void { this.selectedPhoto = null; }

  addReaction(photo: GalleryPhoto, emoji: string, event?: Event): void {
    event?.stopPropagation();
    if (photo.reacting) return;
    photo.reacting = true;

    fetch(`/api/events/${encodeURIComponent(this.eventId)}/photos/${encodeURIComponent(photo.id)}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji })
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Reaction failed');
        return data;
      })
      .then(data => photo.reactions = data.reactions)
      .catch(() => this.errorMessage = 'That reaction could not be added.')
      .finally(() => photo.reacting = false);
  }

  loadImages(): void {
    if (!this.eventId || this.loading) return;
    this.loading = true;

    fetch(`/api/events/${encodeURIComponent(this.eventId)}/photos?limit=${this.limit}&offset=${this.offset}`)
      .then(response => {
        if (!response.ok) throw new Error('Could not load gallery');
        return response.json();
      })
      .then((photos: GalleryPhoto[]) => {
        this.photos.push(...photos);
        this.offset += photos.length;
        this.allLoaded = photos.length < this.limit;
      })
      .catch(() => this.errorMessage = 'The gallery could not be loaded.')
      .finally(() => this.loading = false);
  }

  scrollToTop(): void { window.scrollTo({ top: 0, behavior: 'smooth' }); }

  private loadEvent(): void {
    fetch(`/api/events/${encodeURIComponent(this.eventId)}`)
      .then(response => {
        if (!response.ok) throw new Error('Event not found');
        return response.json();
      })
      .then(event => this.event = event)
      .catch(() => this.errorMessage = 'This wedding link is not available.');
  }
}
