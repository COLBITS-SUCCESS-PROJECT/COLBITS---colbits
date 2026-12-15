/** Unit tests for the UserMenu molecule. */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UserMenu } from './UserMenu'

function renderMenu() {
  const onChangePassword = vi.fn()
  const onLogout = vi.fn()
  render(
    <>
      <p>outside</p>
      <UserMenu
        name="Monica C."
        roleLabel="Operador"
        label="Menú de usuario"
        changePasswordLabel="Cambiar contraseña"
        onChangePassword={onChangePassword}
        logoutLabel="Cerrar sesión"
        onLogout={onLogout}
      />
    </>
  )
  return {
    onChangePassword,
    onLogout,
    trigger: screen.getByRole('button', { name: 'Menú de usuario' }),
  }
}

describe('UserMenu', () => {
  it('opens with the name, the role and both actions', async () => {
    const { trigger } = renderMenu()
    expect(screen.queryByText('Operador')).not.toBeInTheDocument()

    await userEvent.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Operador')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cambiar contraseña' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })

  it('runs the chosen action and closes', async () => {
    const { trigger, onChangePassword, onLogout } = renderMenu()

    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
    expect(onChangePassword).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape, giving focus back to the avatar, and on a click outside', async () => {
    const { trigger } = renderMenu()

    await userEvent.click(trigger)
    await userEvent.keyboard('{Escape}')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()

    await userEvent.click(trigger)
    await userEvent.click(screen.getByText('outside'))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
})
