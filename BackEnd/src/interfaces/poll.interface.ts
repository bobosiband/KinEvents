export interface IPollOption {
  id: string
  label: string
  votes: string[]
}

export interface IPoll {
  id: string
  question: string
  options: IPollOption[]
  eventId?: string
  createdBy: string
  createdAt: string
  closesAt: string
  closedAt?: string
  closedBy?: string
  deletedAt?: string | null
}
