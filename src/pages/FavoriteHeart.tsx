import { Heart } from 'lucide-react'

export default function FavoriteHeart({ saved, onToggle, name }: { saved: boolean; onToggle: () => void; name?: string }) {
  const action = saved ? '관심 아파트에서 해제' : '관심 아파트에 저장'
  return <button type="button" className={`icon-button favorite-heart${saved ? ' is-saved' : ''}`} aria-pressed={saved}
    aria-label={name ? `${name} ${action}` : action} title={action} onClick={onToggle}>
    <Heart size={19} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>
}
