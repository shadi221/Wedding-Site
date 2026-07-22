import { Component } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { WebcamImage, WebcamInitError } from 'ngx-webcam';


@Component({
  selector: 'app-selfie',
  standalone: false,
  templateUrl: './selfie.component.html',
  styleUrl: './selfie.component.css'
})
export class SelfieComponent {
selectedFile?: File;
  previewUrl: string | ArrayBuffer | null = null;
  successMessage = '';


  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (file) {
      this.selectedFile = file;

      const reader = new FileReader();
      reader.onload = () => this.previewUrl = reader.result;
      reader.readAsDataURL(file);
    }
  }

  upload(): void {
  if (!this.selectedFile) return;

  const formData = new FormData();
  formData.append('image', this.selectedFile);

  fetch('http://192.168.1.101:3000/upload', {
    method: 'POST',
    body: formData
  })
  .then(response => response.json())
  .then(data => {
    if (data.status === 'success') {
      this.successMessage = '✅ Photo uploaded successfully!';
      this.previewUrl = null;
      this.selectedFile = undefined;
    } else if (data.status === 'rejected') {
      this.successMessage = '❌ Your photo was rejected. Please upload a different one.';
    } else {
      this.successMessage = '❌ Something went wrong. Please try again.';
    }
    setTimeout(() => this.successMessage = '', 4000); // Auto-hide
  })
  .catch(() => {
    this.successMessage = '❌ Upload failed. Please try again.';
    setTimeout(() => this.successMessage = '', 4000);
  });
}

  retakePhoto(): void {
  this.selectedFile = undefined;
  this.previewUrl = null;
  const input = document.getElementById('cameraInput') as HTMLInputElement;
  if (input) {
    input.value = ''; // Reset file input
  }
}

}
