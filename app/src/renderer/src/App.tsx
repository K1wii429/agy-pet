import { GalleryPicker } from './components/GalleryPicker';
import { PetStage } from './components/PetStage';

export function App() {
  const hash = window.location.hash || '#/pet';
  if (hash.startsWith('#/gallery')) {
    return <GalleryPicker />;
  }
  return <PetStage />;
}
