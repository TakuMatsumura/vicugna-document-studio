import {
  proposalReview, reviewDecision,
  type ProposalItem, type ProposalReview, type ReviewChoice,
} from '../../packages/editor/index.ts'
import { edit, parse, type Item, type LocalDocument } from './document.ts'

type Suggestion = { row: string; value: string; reason: string }
export type Snapshot = { text: string; decisions: readonly ReviewChoice[] }
export type Action = ReviewChoice['action']
const labels = {
  accept: '反映済み', revise: '修正済み', hold: '保留', reject: '却下', retry: '再提案待ち',
} as const
export type Proposal = Suggestion & {
  item: Item
  model: ProposalItem
  review: ProposalReview
  decision?: (typeof labels)[Action]
  related: string[]
}

// Only the built-in workshop has suggestions. File changes start a new review.
export function workshopProposals(
  suggestions: readonly Suggestion[], fields: Item[], decisions: readonly ReviewChoice[],
): Proposal[] {
  return suggestions.map(suggestion => {
    const row = fields.filter(f => f.row === suggestion.row)
    const item = row.find(f => f.label === '登録期限')!
    const model = {
      proposalId: 'workshop', itemId: suggestion.row, fieldId: item.fieldId, newValue: suggestion.value,
    }
    const review = proposalReview(model, decisions)
    const related = row.filter(f => f.label === '会場' || f.label === '開催日')
      .map(f => f.label + ' ' + f.text)
    return {
      ...suggestion, item, model, review, related,
      decision: review.choice && labels[review.choice.action],
    }
  })
}

// Keep the decision and its draft in the same undo step. A retry or hold never edits text.
export async function changeDraft(
  file: LocalDocument, present: Snapshot, proposals: Proposal[], fieldId: string,
  value: string, action?: Action,
): Promise<Snapshot> {
  const proposal = proposals.find(p => p.item.fieldId === fieldId)
  const remaining = proposal
    ? present.decisions.filter(d =>
        d.proposalId !== proposal.model.proposalId || d.itemId !== proposal.model.itemId)
    : present.decisions
  let decisions = remaining
  let replacement: string | undefined = value
  if (action) {
    if (!proposal) throw Error('対象の提案を再確認してください。')
    const current = parse(present.text, file.demo).fields.find(f => f.fieldId === fieldId)
    if (!file.demo || !current?.editable || current.row !== proposal.row ||
        current.label !== '登録期限' || current.text !== proposal.item.text)
      throw Error('対象の原稿を再確認してください。')
    const { proposalId, itemId } = proposal.model
    const choice = { proposalId, itemId, action, newValue: action === 'revise' ? value : undefined }
    const result = reviewDecision(proposals.map(p => p.model), present.decisions, choice)
    if (!result.changed) return present
    if (proposal.review.status === 'accepted' && result.status !== 'accepted')
      throw Error('先に原稿の値に戻してください。')
    decisions = [...remaining, choice]
    replacement = result.finalValue
  }
  const text = replacement === undefined
    ? present.text
    : await edit({ ...file, text: present.text }, fieldId, replacement)
  return { text, decisions }
}
