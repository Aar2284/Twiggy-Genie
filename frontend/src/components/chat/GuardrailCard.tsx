import type { GuardrailThreadItem } from '../../state/ChatContext'

interface GuardrailCardProps {
  item: GuardrailThreadItem
  onAction: (message: string) => void
  disabled?: boolean
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
}

function titleFor(code: string): string {
  switch (code) {
    case 'CUISINE_NOT_AVAILABLE':
      return 'Cuisine not available'
    case 'EXCLUSION_VIOLATION':
      return 'Dish kept off your cart'
    case 'ETA_CONSTRAINT_EXCEEDED':
      return 'ETA limit protected'
    case 'CART_REPLACE_REQUIRES_CONFIRMATION':
      return 'Keep your current cart?'
    default:
      return 'A quick check before continuing'
  }
}

export default function GuardrailCard({ item, onAction, disabled = false }: GuardrailCardProps) {
  const details = item.details
  const alternatives = asStringList(details.closest_alternatives)
  const requestedCuisine = asString(details.requested_cuisine)
  const supportedCuisines = asStringList(details.supported_cuisines)
  const dishName = asString(details.dish_name)
  const excludedTerms = asStringList(details.excluded_terms)
  const requestedEta = asNumber(details.requested_max_eta_minutes)
  const actualEta = asNumber(details.eta_minutes)
  const itemCount =
    asNumber(details.item_count) ?? asNumber(details.cart_item_count) ?? undefined
  const currentRestaurant =
    asString(details.current_restaurant_name) ?? asString(details.restaurant_name)

  let description = item.message
  if (item.code === 'CUISINE_NOT_AVAILABLE') {
    description = `${requestedCuisine ?? 'That'} cuisine isn't available in Twiggy right now.${
      supportedCuisines.length > 0 ? ` We currently offer ${supportedCuisines.join(', ')}.` : ''
    }`
  } else if (item.code === 'EXCLUSION_VIOLATION') {
    description = `${dishName ?? 'That dish'} matches something you asked to avoid, so it was kept out of your cart.`
  } else if (item.code === 'ETA_CONSTRAINT_EXCEEDED') {
    const subject = dishName ? `${dishName} arrives in ${actualEta ?? 'more'} min` : `Your cart arrives in ${actualEta ?? 'more'} min`
    description = `${subject}${requestedEta !== undefined ? `, over your ${requestedEta}-minute limit` : ''}. Choose something faster or relax the limit before continuing.`
  } else if (item.code === 'CART_REPLACE_REQUIRES_CONFIRMATION') {
    const cartText =
      itemCount !== undefined && currentRestaurant
        ? `Your cart has ${itemCount} item${itemCount === 1 ? '' : 's'} from ${currentRestaurant}.`
        : currentRestaurant
          ? `Your cart already has items from ${currentRestaurant}.`
          : 'Your cart already has items.'
    description = `${cartText} Twiggy carts hold one restaurant at a time — confirm before switching so your current items stay safe.`
  }

  return (
    <div className={`card guardrail-card guardrail-${item.code.toLowerCase()}`}>
      <div className="guardrail-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
          <path
            d="M12 3.5 21 19.5H3L12 3.5Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M12 9.5v4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="12" cy="16.4" r="1" fill="currentColor" />
        </svg>
      </div>
      <div className="guardrail-body">
        <div className="guardrail-heading">
          <span className="inline-card-label">Smart guardrail</span>
          <h3>{titleFor(item.code)}</h3>
        </div>
        <p className="guardrail-description">{description}</p>

        {item.code === 'CUISINE_NOT_AVAILABLE' && alternatives.length > 0 && (
          <div className="guardrail-actions">
            <span className="guardrail-hint">Explore an alternative:</span>
            <div className="chip-row">
              {alternatives.map((alternative) => (
                <button
                  key={alternative}
                  type="button"
                  className="chip guardrail-chip"
                  onClick={() => onAction(`Show me ${alternative} options`)}
                  disabled={disabled}
                >
                  Try {alternative}
                </button>
              ))}
            </div>
          </div>
        )}

        {item.code === 'EXCLUSION_VIOLATION' && excludedTerms.length > 0 && (
          <div className="guardrail-actions">
            <span className="guardrail-hint">Excluded:</span>
            <div className="badge-row">
              {excludedTerms.map((term) => (
                <span key={term} className="badge badge-allergen">
                  {term}
                </span>
              ))}
            </div>
          </div>
        )}

        {item.code === 'ETA_CONSTRAINT_EXCEEDED' && actualEta !== undefined && (
          <div className="guardrail-actions">
            <button
              type="button"
              className="chip guardrail-chip"
              onClick={() =>
                onAction(`I'm okay with up to ${actualEta} minutes, find me a good option`)
              }
              disabled={disabled}
            >
              Relax to {actualEta} min
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
