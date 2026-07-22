import { Component, HostListener, OnInit } from '@angular/core';

@Component({
  selector: 'app-gallery',
  standalone: false,
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.css'
})
export class GalleryComponent {
images: string[] = [];
  offset = 0;
  limit = 12;
  loading = false;
  allLoaded = false;
  selectedImage: string | null = null;


  ngOnInit(): void {
    this.loadImages();
  }

  @HostListener('window:scroll', [])
  onScroll(): void {
    if (
      (window.innerHeight + window.scrollY) >= document.body.offsetHeight - 100 &&
      !this.loading && !this.allLoaded
    ) {
      this.loadImages();
    }
  }

  openImage(imageUrl: string): void {
  this.selectedImage = imageUrl;
}

closeImage(): void {
  this.selectedImage = null;
}

  loadImages(): void {
    this.loading = true;
    fetch(`http://192.168.1.101:3000/images?limit=${this.limit}&offset=${this.offset}`)
      .then(res => res.json())
      .then(data => {
        if (data.length === 0) {
          this.allLoaded = true;
        } else {
          this.images.push(...data);
          this.offset += this.limit;
        }
        this.loading = false;
      })
      .catch(err => {
        console.error('Error loading images:', err);
        this.loading = false;
      });
  }

  scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
}
