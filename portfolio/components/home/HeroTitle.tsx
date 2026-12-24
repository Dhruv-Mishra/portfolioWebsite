import Lettering from '@/components/ui/Lettering';
import title from '@/components/ui/titles/home.json';
import './hero-title.css';

/** "Who is Dhruv?", the largest of the hand-drawn titles. */
export default function HeroTitle() {
  return <h1 className="hero-title"><Lettering title={title} /></h1>;
}
