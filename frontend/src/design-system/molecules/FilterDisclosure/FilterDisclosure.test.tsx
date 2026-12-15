/** Unit tests for the FilterDisclosure molecule. */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FilterDisclosure } from './FilterDisclosure'

const renderDisclosure = (defaultOpen?: boolean) =>
  render(
    <FilterDisclosure
      summary="Filtros · Última semana"
      showLabel="Mostrar filtros"
      hideLabel="Ocultar filtros"
      defaultOpen={defaultOpen}
    >
      <label>
        Zona
        <input />
      </label>
    </FilterDisclosure>
  )

describe('FilterDisclosure', () => {
  it('starts folded and unfolds the filters it controls', async () => {
    // Arrange
    renderDisclosure()
    const toggle = screen.getByRole('button', { name: 'Mostrar filtros' })
    const panel = screen.getByLabelText('Zona').closest('div')

    // Assert: folded on phones, always shown from md up
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('Filtros · Última semana')
    expect(toggle).toHaveAttribute('aria-controls', panel?.id)
    expect(panel).toHaveClass('hidden', 'md:block')

    // Act
    await userEvent.click(toggle)

    // Assert
    expect(screen.getByRole('button', { name: 'Ocultar filtros' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
    expect(panel).not.toHaveClass('hidden')
  })

  it('can start unfolded', () => {
    renderDisclosure(true)
    expect(screen.getByRole('button', { name: 'Ocultar filtros' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
  })
})
