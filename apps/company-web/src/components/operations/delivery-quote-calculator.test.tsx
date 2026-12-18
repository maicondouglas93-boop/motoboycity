import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@motoboycity/api-client';
import type {
  CompanyAddressItem,
  CompanyDeliveryQuoteResult,
  ServiceTypeItem,
} from '@motoboycity/types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeliveryQuoteCalculator } from './delivery-quote-calculator';
import type { SelectedGoogleAddress } from './google-address-autocomplete';

const mocks = vi.hoisted(() => ({
  getAddress: vi.fn(),
  listServiceTypes: vi.fn(),
  quote: vi.fn(),
  create: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  companyAddressApi: { get: mocks.getAddress },
  serviceTypesApi: { list: mocks.listServiceTypes },
  deliveriesApi: {
    quote: mocks.quote,
    create: mocks.create,
  },
}));

const sampleGoogleAddress: SelectedGoogleAddress = {
  label: 'Av. Antônio Florêncio Alvim, Lajinha - MG, 36980-000, Brasil',
  street: 'Avenida Antônio Florêncio Alvim',
  number: '',
  city: 'Lajinha',
  state: 'MG',
  zip: '36980000',
  lat: -20.151,
  lng: -41.621,
};

vi.mock('./google-address-autocomplete', () => ({
  GoogleAddressAutocomplete: ({
    id,
    value,
    onValueChange,
    onAddressChange,
  }: {
    id?: string;
    value: string;
    onValueChange: (value: string) => void;
    onAddressChange: (address: SelectedGoogleAddress | null) => void;
  }) => (
    <div>
      <input
        id={id}
        aria-label="Pesquisar endereço de entrega"
        value={value}
        onChange={(event) => {
          onValueChange(event.target.value);
          onAddressChange(null);
        }}
      />
      <button
        type="button"
        onClick={() => {
          onValueChange(sampleGoogleAddress.label);
          onAddressChange(sampleGoogleAddress);
        }}
      >
        Selecionar sugestão mock
      </button>
    </div>
  ),
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
}));

const pickupAddress: CompanyAddressItem = {
  id: 'addr-1',
  label: 'Principal',
  street: 'Rua da Loja',
  number: '100',
  complement: null,
  city: 'Lajinha',
  state: 'MG',
  zip: '36980000',
  lat: -20.15,
  lng: -41.62,
};

const serviceTypes: ServiceTypeItem[] = [
  {
    id: 'st-1',
    code: 'MOTO',
    name: 'Moto',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const quoteResult: CompanyDeliveryQuoteResult = {
  serviceTypeId: 'st-1',
  serviceTypeName: 'Moto',
  pickupAddress: 'Rua da Loja, 100, Lajinha - MG, 36980000',
  destinationAddress: 'Avenida Antônio Florêncio Alvim, 900, Lajinha - MG, 36980000',
  distanceKm: 3.4,
  durationMinutes: 11,
  chargeableDistanceKm: 1.4,
  distanceFee: 2.8,
  subtotal: 10.8,
  requiresReturn: true,
  returnValue: 5,
  surchargeLabel: 'Chuva',
  surchargeValue: 2.2,
  totalValue: 18,
  quotedAt: '2026-12-18T18:00:00.000Z',
};

function renderCalculator() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DeliveryQuoteCalculator token="jwt-company" />
    </QueryClientProvider>,
  );
}

describe('DeliveryQuoteCalculator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAddress.mockResolvedValue({ address: pickupAddress });
    mocks.listServiceTypes.mockResolvedValue(serviceTypes);
    mocks.quote.mockResolvedValue(quoteResult);
  });

  it('pesquisa endereço, calcula cotação apenas para consulta e exibe detalhamento completo', async () => {
    renderCalculator();

    expect(await screen.findByText(/Rua da Loja, 100/)).toBeInTheDocument();
    expect(screen.getByText('Apenas consulta')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Selecionar sugestão mock' }));
    fireEvent.change(screen.getByLabelText('Número (opcional)'), { target: { value: '900' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Exige retorno à coleta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Calcular cotação' }));

    await waitFor(() => {
      expect(mocks.quote).toHaveBeenCalledWith('jwt-company', {
        serviceTypeId: 'st-1',
        requiresReturn: true,
        dropoffAddress: {
          street: 'Avenida Antônio Florêncio Alvim',
          number: '900',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
          lat: -20.151,
          lng: -41.621,
        },
      });
    });

    expect(mocks.create).not.toHaveBeenCalled();
    expect(screen.getByTestId('quote-total-value')).toHaveTextContent('R$ 18,00');
    expect(screen.getByText('3,4 km')).toBeInTheDocument();
    expect(screen.getByText('11 min')).toBeInTheDocument();
    expect(screen.getByText('Taxa adicional (Chuva)')).toBeInTheDocument();
    expect(screen.getByText('Retorno à coleta')).toBeInTheDocument();
    expect(
      screen.getByText(/Esta simulação não cria pedido nem chama entregador/),
    ).toBeInTheDocument();

    // Alterar o número limpa a cotação anterior para evitar preço defasado.
    fireEvent.change(screen.getByLabelText('Número (opcional)'), { target: { value: '905' } });
    expect(screen.queryByTestId('quote-total-value')).not.toBeInTheDocument();
    expect(screen.getByText('Nenhuma cotação calculada')).toBeInTheDocument();
  });

  it('exibe mensagem do ApiError quando o servidor recusa ou falha na cotação', async () => {
    mocks.quote.mockRejectedValueOnce(
      new ApiError(503, { message: 'Não foi possível calcular a distância deste pedido agora.' }),
    );
    renderCalculator();

    await screen.findByText(/Rua da Loja, 100/);
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar sugestão mock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Calcular cotação' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível calcular a distância deste pedido agora.',
    );
    expect(screen.queryByTestId('quote-total-value')).not.toBeInTheDocument();
  });

  it('orienta a cadastrar endereço de coleta quando a empresa ainda não possui um', async () => {
    mocks.getAddress.mockResolvedValueOnce({ address: null });
    renderCalculator();

    expect(
      await screen.findByText(/Sua empresa ainda não tem endereço de coleta cadastrado/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cadastre no perfil' })).toHaveAttribute(
      'href',
      '/perfil',
    );
    expect(screen.getByRole('button', { name: 'Calcular cotação' })).toBeDisabled();
  });
});
