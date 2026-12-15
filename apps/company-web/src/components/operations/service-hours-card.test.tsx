import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ServiceClosedNotice, ServiceHoursCard } from './service-closed-notice';

const { status } = vi.hoisted(() => ({ status: vi.fn() }));

vi.mock('@/lib/api-client', () => ({ companyBusinessHoursApi: { status } }));

const businessHours = {
  accepting: true,
  nextOpeningLabel: null,
  todayWindows: [],
  schedule: {
    enabled: true,
    todayClosingLabel: 'Fecha hoje às 18:00',
    windows: [
      { weekday: 1, startMinute: 480, endMinute: 720 },
      { weekday: 1, startMinute: 780, endMinute: 1080 },
      { weekday: 5, startMinute: 1080, endMinute: 120 },
    ],
  },
};

function renderHours() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServiceClosedNotice token="token" />
      <ServiceHoursCard token="token" />
    </QueryClientProvider>,
  );
}

describe('ServiceHoursCard', () => {
  it('mostra o fechamento com a semana recolhida e expande todas as faixas', async () => {
    status.mockResolvedValue(businessHours);
    renderHours();

    expect(await screen.findByText('Fecha hoje às 18:00')).toBeVisible();
    const title = screen.getByText('Horários da semana');
    const details = title.closest('details');
    expect(details).not.toHaveAttribute('open');
    expect(status).toHaveBeenCalledTimes(1);

    fireEvent.click(title);
    expect(details).toHaveAttribute('open');
    expect(screen.getAllByRole('term')).toHaveLength(7);
    expect(screen.getByText('Segunda-feira')).toBeVisible();
    expect(screen.getByText('Domingo')).toBeVisible();
    expect(screen.getByText('08:00–12:00 · 13:00–18:00')).toBeVisible();
    expect(screen.getByText('18:00–02:00 (dia seguinte)')).toBeVisible();
  });

  it('preserva o aviso de encerramento manual e mantém a grade disponível', async () => {
    status.mockResolvedValue({ ...businessHours, accepting: false, manuallyClosed: true });
    renderHours();

    expect(await screen.findByText('Horários da semana')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(/encerrados/i);
    expect(screen.queryByText('Fecha hoje às 18:00')).not.toBeInTheDocument();
  });
});
