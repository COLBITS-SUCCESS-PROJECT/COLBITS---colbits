/** Unit — LoadDistributionChart: transformers by peak-load band, with the overload threshold of the service (F-71). */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import '@/i18n'
import type { LoadDistribution } from '../../model/transformers.types'
import { LoadDistributionChart } from './LoadDistributionChart'

const DISTRIBUTION: LoadDistribution = {
  counts: { OPTIMAL: 7, HIGH: 4, OVERLOAD: 1 },
  shares: { OPTIMAL: 58, HIGH: 34, OVERLOAD: 8 },
  withoutLoad: 0,
}

describe('LoadDistributionChart', () => {
  it('lists each band with its range, name, count and share, the top band from the overload threshold', () => {
    render(<LoadDistributionChart distribution={DISTRIBUTION} overloadPercent={90} />)

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '< 50%  Carga óptima7  (58%)',
      '50–90%  Carga alta4  (34%)',
      '> 90%  Sobrecarga / riesgo1  (8%)',
    ])
  })

  it('describes the donut for screen readers', () => {
    render(<LoadDistributionChart distribution={DISTRIBUTION} overloadPercent={90} />)

    expect(
      screen.getByRole('img', { name: 'Carga óptima 7, carga alta 4, sobrecarga o riesgo 1' })
    ).toBeInTheDocument()
  })

  it('says how many transformers had no load reading, and nothing when all had one', () => {
    const { rerender } = render(
      <LoadDistributionChart distribution={DISTRIBUTION} overloadPercent={90} />
    )
    expect(screen.queryByText(/sin lecturas de carga/)).not.toBeInTheDocument()

    rerender(
      <LoadDistributionChart
        distribution={{ ...DISTRIBUTION, withoutLoad: 2 }}
        overloadPercent={85.5}
      />
    )
    expect(
      screen.getByText('Transformadores sin lecturas de carga en el periodo: 2.')
    ).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')[2]).toHaveTextContent('> 85,5%')
  })
})
