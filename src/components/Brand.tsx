import { Link } from 'react-router-dom'
import { cn } from '../lib/utils'

export function Brand({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <Link to="/" className={cn('brand', className)} aria-label="拾页 · 返回书架">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 64 64" role="presentation">
          <rect width="64" height="64" rx="17" fill="currentColor" />
          <path
            d="M17 19.5c5.4-1.6 10.4-.7 15 2.7 4.6-3.4 9.6-4.3 15-2.7v25.1c-5.3-1.5-10.3-.5-15 2.9-4.7-3.4-9.7-4.4-15-2.9V19.5Z"
            fill="#f6efdf"
          />
          <path d="M32 22.2v25.3" stroke="#b55738" strokeWidth="2.2" strokeLinecap="round" />
          <path
            d="M22 27.5c2.7-.4 5 .1 7 1.4M22 33c2.7-.4 5 .1 7 1.4M35 28.9c2-1.3 4.3-1.8 7-1.4M35 34.4c2-1.3 4.3-1.8 7-1.4"
            stroke="#2f2820"
            strokeWidth="1.8"
            strokeLinecap="round"
            fill="none"
            opacity=".55"
          />
          <circle cx="47" cy="17" r="5" fill="#b55738" />
        </svg>
      </span>
      {!compact && (
        <span className="brand-copy">
          <span className="brand-name">拾页</span>
          <span className="brand-sub">SHIYE READER</span>
        </span>
      )}
    </Link>
  )
}
