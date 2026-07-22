import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SelfieComponent } from './pages/selfie/selfie.component';
import { GalleryComponent } from './pages/gallery/gallery.component';
import { AdminComponent } from './pages/admin/admin.component';
import { SlideshowComponent } from './pages/slideshow/slideshow.component';

const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'event/hend-mahmoud' },
  { path: 'event/:eventId', component: SelfieComponent },
  { path: 'event/:eventId/gallery', component: GalleryComponent },
  { path: 'event/:eventId/slideshow', component: SlideshowComponent },
  { path: 'admin/event/:eventId', component: AdminComponent },
  { path: '**', redirectTo: 'event/hend-mahmoud' }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
