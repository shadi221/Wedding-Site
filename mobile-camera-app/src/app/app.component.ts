import { Component } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  standalone: false,
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'mobile-camera-app';
  darkMode = false;
  eventId = 'hend-mahmoud';
  showNavigation = true;

  constructor(private readonly router: Router) {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(event => {
        const match = event.urlAfterRedirects.match(/^\/(?:admin\/)?event\/([^/?]+)/);
        this.eventId = match?.[1] ?? 'hend-mahmoud';
        this.showNavigation = !event.urlAfterRedirects.includes('/slideshow');
      });
  }

  toggleDarkMode(): void {
    this.darkMode = !this.darkMode;
    document.body.classList.toggle('dark-mode', this.darkMode);
  }
}
