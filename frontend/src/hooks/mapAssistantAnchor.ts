/** Lets the signed-in shell mount the assistant controls inside the map viewport. */
import { createContext } from 'react'

export const MapAssistantAnchor = createContext<((element: HTMLDivElement | null) => void) | null>(
  null
)
