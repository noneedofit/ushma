import wide from '../assets/band/poster.webp'
import tall from '../assets/band/poster-tall.webp'

// The still that shows while the band loads, and stays if 3D can't run.
// Inline styles, because the dashboard's CSS shouldn't carry the band's.
export default function Poster() {
  return (
    <picture>
      <source media="(max-aspect-ratio: 4/5)" srcSet={tall} />
      <img src={wide} alt="" style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', objectFit: 'cover', background: '#281438' }} />
    </picture>
  )
}
