import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mutations = vi.hoisted(() => ({ addComment: vi.fn(), submitAnswer: vi.fn() }));
vi.mock('@/modules/trpc/client', () => ({
  default: {
    demandContactCheck: {
      addComment: { useMutation: () => ({ mutateAsync: mutations.addComment }) },
      submitAnswer: {
        useMutation: ({ onSuccess }: { onSuccess: () => void }) => ({
          isPending: false,
          mutate: (input: unknown) => {
            mutations.submitAnswer(input);
            onSuccess();
          },
        }),
      },
    },
  },
}));

import { ContactCheckAnswer } from './ContactCheckAnswer';

const token = '00000000-0000-4000-8000-000000000001';

describe('ContactCheckAnswer', () => {
  beforeEach(() => {
    mutations.addComment.mockReset().mockResolvedValue(undefined);
    mutations.submitAnswer.mockReset();
  });

  it('says the link is no longer valid, without any action, when there is no token', () => {
    render(<ContactCheckAnswer token={null} />);

    expect(screen.getByRole('heading', { name: "Ce lien n'est plus valide" })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('thanks right away after a « yes », already recorded when the page renders, and offers the comment', () => {
    render(<ContactCheckAnswer token={token} linkAnswer={true} />);

    expect(screen.getByRole('heading', { name: 'Merci pour votre retour !' })).toBeInTheDocument();
    expect(screen.queryByText(/Nous relançons/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /en dire plus/ })).toBeInTheDocument();
    expect(mutations.submitAnswer).not.toHaveBeenCalled();
  });

  it('records a « no » only once confirmed, then announces the reminder and offers the comment', () => {
    render(<ContactCheckAnswer token={token} linkAnswer={false} />);

    expect(screen.getByRole('heading', { name: 'Confirmez votre réponse' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(mutations.submitAnswer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: "Confirmer : je n'ai pas été contacté(e)" }));

    expect(mutations.submitAnswer.mock.calls).toStrictEqual([[{ contacted: false, token }]]);
    expect(screen.getByRole('heading', { name: 'Merci pour votre retour !' })).toBeInTheDocument();
    expect(screen.getByText(/Nous relançons la structure en charge de votre demande/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /en dire plus/ })).toBeInTheDocument();
  });

  it('sends the comment, then confirms it', async () => {
    render(<ContactCheckAnswer token={token} linkAnswer={true} />);
    fireEvent.change(screen.getByRole('textbox', { name: /en dire plus/ }), { target: { value: 'Aucun appel reçu' } });

    fireEvent.click(screen.getByRole('button', { name: 'Envoyer mon commentaire' }));

    await waitFor(() => expect(screen.getByText('Votre commentaire a bien été envoyé.')).toBeInTheDocument());
    expect(mutations.addComment.mock.calls).toStrictEqual([[{ comment: 'Aucun appel reçu', token }]]);
  });

  it('does not send an empty comment', async () => {
    render(<ContactCheckAnswer token={token} linkAnswer={true} />);

    fireEvent.click(screen.getByRole('button', { name: 'Envoyer mon commentaire' }));

    await waitFor(() => expect(screen.getByText('Le commentaire est requis')).toBeInTheDocument());
    expect(mutations.addComment).not.toHaveBeenCalled();
  });
});
