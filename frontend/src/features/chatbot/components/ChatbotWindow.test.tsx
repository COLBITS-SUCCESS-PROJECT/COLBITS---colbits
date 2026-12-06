/** Verify the bilingual preview, focus and in-session draft. */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { ChatbotWindow } from './ChatbotWindow'

it('switches languages with the draft intact and keeps the draft when reopened', async () => {
  await i18n.changeLanguage('es-CO')
  const user = userEvent.setup()
  const onClose = vi.fn()
  const { rerender } = render(<ChatbotWindow open onClose={onClose} />)
  await user.type(screen.getByRole('textbox', { name: 'Tu pregunta' }), 'Circuito 2')
  expect(screen.getByRole('button', { name: 'Enviar pregunta' })).toBeDisabled()
  await act(async () => {
    await i18n.changeLanguage('en')
  })
  expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('Circuito 2')
  expect(screen.getByRole('dialog', { name: 'Colbits assistant' })).toBeVisible()
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
  rerender(<ChatbotWindow open={false} onClose={onClose} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  rerender(<ChatbotWindow open onClose={onClose} />)
  expect(screen.getByRole('textbox')).toHaveValue('Circuito 2')
  await act(async () => {
    await i18n.changeLanguage('es-CO')
  })
})
