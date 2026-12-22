export const mockScenarios = [
  'happy-path',
  'clarify',
  'over-budget',
  'multi-turn-edit',
  'injection',
  'closed',
] as const

export type MockScenarioName = (typeof mockScenarios)[number]
