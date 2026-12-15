import { redirect } from 'next/navigation';

// Parity §7.4: the standard discovery surface is the Tinder-style swipe deck.
// The deck lives on /matches (GET /matches returns swipe candidates + like/pass/
// super_like actions). /recommendations is the advanced content-recommendation
// stack and is reached from the matching hub, not the Discover tab.
export default function DiscoverPage() {
  redirect('/matches');
}
