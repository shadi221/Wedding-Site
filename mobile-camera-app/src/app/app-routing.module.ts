import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SelfieComponent } from './pages/selfie/selfie.component';
import { GalleryComponent } from './pages/gallery/gallery.component';

const routes: Routes = [
  { path: '', component: SelfieComponent },
  { path: 'gallery', component: GalleryComponent }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
