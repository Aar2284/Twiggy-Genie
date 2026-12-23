import { useEffect, useState } from 'react'
import type { Preview } from '../../types/contract'

interface PreviewCardProps {
  preview: Preview
  superseded?: boolean
  onConfirm?: () => void
  onModify?: () => void
  confirmDisabled?: boolean
}

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

export default function PreviewCard({
  preview,
  superseded = false,
  onConfirm,
  onModify,
  confirmDisabled = false,
}: PreviewCardProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (superseded) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [superseded])

  const expiresAt = new Date(preview.expires_at).getTime()
  const remainingSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const expired = remainingSeconds <= 0
  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = String(remainingSeconds % 60).padStart(2, '0')

  return (
    <div className={`card inline-card preview-card${superseded ? ' superseded' : ''}`}>
      <div className="inline-card-header">
        <div>
          <div className="inline-card-label">Order preview</div>
          <h3>{preview.restaurant.name}</h3>
          <span className="muted">{preview.restaurant.city}</span>
        </div>
        <span className={`preview-expiry${expired ? ' expired' : ''}`}>
          {superseded ? 'Superseded' : expired ? 'Preview expired' : `Expires in ${minutes}:${seconds}`}
        </span>
      </div>

      {preview.requires_extra_confirmation && (
        <div className="preview-warning">
          Total {rupees(preview.total)} is above ₹2,000 — you will be asked to confirm again.
        </div>
      )}

      <ul className="preview-items">
        {preview.items.map((item) => (
          <li key={item.item_id} className="preview-item">
            <span>
              <span className="cart-qty">{item.quantity}×</span> {item.name}
            </span>
            <span>{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>

      <div className="cart-totals">
        <div>
          <span>Subtotal</span>
          <span>{rupees(preview.subtotal)}</span>
        </div>
        <div>
          <span>Delivery fee</span>
          <span>{rupees(preview.delivery_fee)}</span>
        </div>
        <div className="cart-total">
          <span>Total</span>
          <span>{rupees(preview.total)}</span>
        </div>
        <div>
          <span>ETA</span>
          <span>{preview.eta_minutes} min</span>
        </div>
      </div>

      <p className="muted preview-address">Delivering to {preview.delivery_address}</p>

      {preview.warnings.length > 0 && (
        <ul className="cart-warnings">
          {preview.warnings.map((warning) => (
            <li key={warning.code}>{warning.message}</li>
          ))}
        </ul>
      )}

      {!superseded && !expired && (onConfirm || onModify) && (
        <div className="inline-card-actions">
          {onModify && (
            <button type="button" className="button-secondary" onClick={onModify} disabled={confirmDisabled}>
              Modify
            </button>
          )}
          {onConfirm && (
            <button type="button" onClick={onConfirm} disabled={confirmDisabled}>
              {preview.requires_extra_confirmation
                ? `Yes, place this ${rupees(preview.total)} order`
                : 'Yes, place order'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
