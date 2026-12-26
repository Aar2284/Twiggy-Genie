import type { CartItem, VegType } from '../../types/contract'

interface CartItemRowProps {
  item: CartItem
  busy: boolean
  disabled: boolean
  onDecrease: () => void
  onIncrease: () => void
  onRemove: () => void
}

function rupees(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`
}

function dietLabel(vegType: VegType): string {
  if (vegType === 'veg') return 'Veg'
  if (vegType === 'egg') return 'Egg'
  return 'Non-veg'
}

export default function CartItemRow({
  item,
  busy,
  disabled,
  onDecrease,
  onIncrease,
  onRemove,
}: CartItemRowProps) {
  return (
    <li className={`cart-item-row${item.is_compatible ? '' : ' incompatible'}`}>
      <div className="cart-item-main">
        <div className="cart-item-name">
          <span className="cart-qty">{item.quantity}×</span> {item.name}
        </div>
        <div className="badge-row">
          <span className={`badge badge-${item.veg_type}`}>{dietLabel(item.veg_type)}</span>
          {item.jain_friendly && <span className="badge badge-jain">Jain</span>}
          <span className="badge">Spice {item.spice_level}/5</span>
          {item.allergens.map((allergen) => (
            <span key={allergen} className="badge badge-allergen">
              {allergen}
            </span>
          ))}
        </div>
        {!item.is_compatible && (
          <div className="cart-warning">
            Not compatible with your profile
            {item.incompatibility_reasons.length > 0 ? ` (${item.incompatibility_reasons.join(', ')})` : ''}
          </div>
        )}
      </div>

      <div className="cart-item-controls">
        <div className="qty-controls" aria-label={`Quantity for ${item.name}`}>
          <button
            type="button"
            className="qty-button"
            onClick={onDecrease}
            disabled={disabled || busy || item.quantity <= 1}
            aria-label={`Decrease ${item.name} quantity`}
          >
            −
          </button>
          <span className="qty-value">{item.quantity}</span>
          <button
            type="button"
            className="qty-button"
            onClick={onIncrease}
            disabled={disabled || busy || item.quantity >= 20}
            aria-label={`Increase ${item.name} quantity`}
          >
            +
          </button>
        </div>
        <strong className="cart-line-total">{rupees(item.line_total)}</strong>
        <button
          type="button"
          className="link-button"
          onClick={onRemove}
          disabled={disabled || busy}
          aria-label={`Remove ${item.name} from cart`}
        >
          {busy && <span className="btn-spinner" aria-hidden="true" />}
          {busy ? 'Removing?' : 'Remove'}
        </button>
      </div>
    </li>
  )
}
