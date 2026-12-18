import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import {
  GoogleMapsApiError,
  GoogleMapsNoRouteError,
  GoogleMapsNotConfiguredError,
  GoogleMapsService,
  GoogleMapsTimeoutError,
} from './google-maps.service';

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response;
}

describe('GoogleMapsService', () => {
  let service: GoogleMapsService;
  let config: { get: jest.Mock };
  let fetchSpy: jest.SpyInstance;

  const request = {
    origin: { lat: -23.55, lng: -46.63 },
    destination: { lat: -23.56, lng: -46.64 },
  };

  beforeEach(async () => {
    config = { get: jest.fn() };
    fetchSpy = jest.spyOn(globalThis, 'fetch');

    const module: TestingModule = await Test.createTestingModule({
      providers: [GoogleMapsService, { provide: ConfigService, useValue: config }],
    }).compile();

    service = module.get(GoogleMapsService);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  describe('geocode', () => {
    function resultado(locationType: string, partialMatch?: boolean) {
      return {
        status: 'OK',
        results: [
          {
            partial_match: partialMatch,
            geometry: {
              location: { lat: -20.1522, lng: -41.6232 },
              location_type: locationType,
            },
          },
        ],
      };
    }

    it('devolve a coordenada quando o Google acerta o prédio', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado('ROOFTOP')));

      await expect(service.geocode('Rua X, 1')).resolves.toEqual({
        lat: -20.1522,
        lng: -41.6232,
      });
    });

    it('aceita coordenada interpolada entre dois números da rua', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado('RANGE_INTERPOLATED')));

      await expect(service.geocode('Rua X, 1')).resolves.not.toBeNull();
    });

    it('descarta uma correspondência parcial na validação do destino Partner', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado('ROOFTOP', true)));

      await expect(service.geocode('Rua X, 1', { rejectPartialMatch: true })).resolves.toBeNull();
      await expect(service.geocode('Rua X, 1')).resolves.toEqual({ lat: -20.1522, lng: -41.6232 });
    });

    it('descarta APPROXIMATE, que é o centro da cidade e não o endereço', async () => {
      // Aceitar isto seria pior que nao conferir: a regra compararia a posicao
      // do motoboy com o centro de Lajinha e recusaria entrega que aconteceu.
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado('APPROXIMATE')));

      await expect(service.geocode('Rua X, 1')).resolves.toBeNull();
    });

    it('descarta GEOMETRIC_CENTER, que é o centro da rua', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado('GEOMETRIC_CENTER')));

      await expect(service.geocode('Rua X, 1')).resolves.toBeNull();
    });

    it('devolve null quando o endereço não existe, sem lançar', async () => {
      // Endereco mal digitado nao pode impedir a loja de lancar o pedido.
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse({ status: 'ZERO_RESULTS' }));

      await expect(service.geocode('Rua Inexistente, 999')).resolves.toBeNull();
    });

    it('lança quando o problema é nosso, e não do endereço', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(
        jsonResponse({ status: 'REQUEST_DENIED', error_message: 'chave sem permissão' }),
      );

      await expect(service.geocode('Rua X, 1')).rejects.toBeInstanceOf(GoogleMapsApiError);
    });
  });

  /**
   * `localizar` diz onde o Google achou o endereço E com que precisão: é o que
   * separa "achou a rua" (dá para cobrar) de "achou a região" (não dá), que
   * `geocode` esconde por só servir à conferência de presença.
   */
  describe('localizar', () => {
    function resultado(locationType?: string) {
      return {
        status: 'OK',
        results: [
          {
            geometry: {
              location: { lat: -20.1522, lng: -41.6232 },
              ...(locationType ? { location_type: locationType } : {}),
            },
          },
        ],
      };
    }

    it.each(['ROOFTOP', 'RANGE_INTERPOLATED', 'GEOMETRIC_CENTER', 'APPROXIMATE'])(
      'devolve o ponto com a precisão %s',
      async (precisao) => {
        config.get.mockReturnValue('fake-api-key');
        fetchSpy.mockResolvedValue(jsonResponse(resultado(precisao)));

        await expect(service.localizar('Rua X, 1')).resolves.toEqual({
          lat: -20.1522,
          lng: -41.6232,
          precisao,
        });
      },
    );

    it('sem precisão declarada, vale o pior caso', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse(resultado()));

      await expect(service.localizar('Rua X, 1')).resolves.toMatchObject({
        precisao: 'APPROXIMATE',
      });
    });

    it('devolve null quando o endereço não existe, e lança quando o problema é nosso', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValueOnce(jsonResponse({ status: 'ZERO_RESULTS' }));
      await expect(service.localizar('Rua Inexistente, 999')).resolves.toBeNull();

      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ status: 'REQUEST_DENIED', error_message: 'chave sem permissão' }),
      );
      await expect(service.localizar('Rua X, 1')).rejects.toBeInstanceOf(GoogleMapsApiError);
    });

    it('a chave ausente lança, sem chamar a API', async () => {
      config.get.mockReturnValue(undefined);

      await expect(service.localizar('Rua X, 1')).rejects.toBeInstanceOf(
        GoogleMapsNotConfiguredError,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('confirmPartnerAddress', () => {
    const lajinhaQuery = {
      street: 'Avenida Antônio Florêncio Alvim',
      number: '900',
      city: 'LAJINHA',
      state: 'MG',
      zip: '36980000',
    };

    function component(longName: string, shortName: string, types: string[]) {
      return { long_name: longName, short_name: shortName, types };
    }

    function geocodeResult(params: {
      locationType: string;
      partialMatch?: boolean;
      lat?: number;
      lng?: number;
      routeLong?: string;
      routeShort?: string;
      streetNumber?: string;
      city?: string;
      state?: string;
      includeComponents?: boolean;
    }) {
      const components =
        params.includeComponents === false
          ? undefined
          : [
              ...(params.routeLong
                ? [component(params.routeLong, params.routeShort ?? params.routeLong, ['route'])]
                : []),
              ...(params.streetNumber
                ? [component(params.streetNumber, params.streetNumber, ['street_number'])]
                : []),
              component(params.city ?? 'Lajinha', params.city ?? 'Lajinha', [
                'administrative_area_level_2',
              ]),
              component(params.state === 'SP' ? 'São Paulo' : 'Minas Gerais', params.state ?? 'MG', [
                'administrative_area_level_1',
              ]),
            ];
      return {
        partial_match: params.partialMatch,
        ...(components ? { address_components: components } : {}),
        geometry: {
          location: { lat: params.lat ?? -20.1522, lng: params.lng ?? -41.6232 },
          location_type: params.locationType,
        },
      };
    }

    it('aceita imóvel ROOFTOP/RANGE_INTERPOLATED exato em 1 chamada', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({
          status: 'OK',
          results: [
            geocodeResult({
              locationType: 'ROOFTOP',
              routeLong: 'Avenida Antônio Florêncio Alvim',
              routeShort: 'Av. Antônio Florêncio Alvim',
              streetNumber: '630',
              lat: -20.1511,
              lng: -41.6222,
            }),
          ],
        }),
      );

      await expect(
        service.confirmPartnerAddress({ ...lajinhaQuery, number: '630' }),
      ).resolves.toEqual({
        routeDestination: { lat: -20.1511, lng: -41.6222 },
        dropoffCoordinate: { lat: -20.1511, lng: -41.6222 },
        precisao: 'ROOFTOP',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('aceita rua confirmada (Av. Antônio Florêncio Alvim, 900) com GEOMETRIC_CENTER e partial_match deixando dropoffCoordinate=null', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({
          status: 'OK',
          results: [
            geocodeResult({
              locationType: 'GEOMETRIC_CENTER',
              partialMatch: true,
              routeLong: 'Avenida Antônio Florêncio Alvim',
              routeShort: 'Av. Antônio Florêncio Alvim',
              lat: -20.1544,
              lng: -41.6255,
            }),
          ],
        }),
      );

      await expect(service.confirmPartnerAddress(lajinhaQuery)).resolves.toEqual({
        routeDestination: { lat: -20.1544, lng: -41.6255 },
        dropoffCoordinate: null,
        precisao: 'GEOMETRIC_CENTER',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('faz fallback sem número quando a 1ª busca cai no CEP 36980-000 (APPROXIMATE) e confirma a rua na 2ª busca', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy
        .mockResolvedValueOnce(
          jsonResponse({
            status: 'OK',
            results: [
              geocodeResult({
                locationType: 'APPROXIMATE',
                partialMatch: true,
                lat: -20.15,
                lng: -41.62,
              }),
            ],
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            status: 'OK',
            results: [
              geocodeResult({
                locationType: 'GEOMETRIC_CENTER',
                routeLong: 'Avenida Antônio Florêncio Alvim',
                routeShort: 'Av. Antônio Florêncio Alvim',
                lat: -20.1544,
                lng: -41.6255,
              }),
            ],
          }),
        );

      await expect(service.confirmPartnerAddress(lajinhaQuery)).resolves.toEqual({
        routeDestination: { lat: -20.1544, lng: -41.6255 },
        dropoffCoordinate: null,
        precisao: 'GEOMETRIC_CENTER',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const secondUrl = fetchSpy.mock.calls[1]?.[0] as URL;
      expect(secondUrl.searchParams.get('address')).toBe(
        'Avenida Antônio Florêncio Alvim, LAJINHA - MG',
      );
    });

    it('aceita ROOFTOP com partial_match quando rua, número, cidade e UF conferem', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValueOnce(
        jsonResponse({
          status: 'OK',
          results: [
            geocodeResult({
              locationType: 'ROOFTOP',
              partialMatch: true,
              routeLong: 'Avenida Antônio Florêncio Alvim',
              routeShort: 'Av. Antônio Florêncio Alvim',
              streetNumber: '900',
              lat: -20.1566,
              lng: -41.6277,
            }),
          ],
        }),
      );

      await expect(service.confirmPartnerAddress(lajinhaQuery)).resolves.toEqual({
        routeDestination: { lat: -20.1566, lng: -41.6277 },
        dropoffCoordinate: { lat: -20.1566, lng: -41.6277 },
        precisao: 'ROOFTOP',
      });
    });

    it('recusa APPROXIMATE, rua diferente (São José vs São João, A vs B, Inexistente vs Principal) e cidade divergente', async () => {
      config.get.mockReturnValue('fake-api-key');

      // 1. Apenas centro da cidade (APPROXIMATE) nas duas chamadas
      fetchSpy
        .mockResolvedValueOnce(
          jsonResponse({ status: 'OK', results: [geocodeResult({ locationType: 'APPROXIMATE' })] }),
        )
        .mockResolvedValueOnce(
          jsonResponse({ status: 'OK', results: [geocodeResult({ locationType: 'APPROXIMATE' })] }),
        );
      await expect(service.confirmPartnerAddress(lajinhaQuery)).resolves.toBeNull();

      // 2. Rua São José vs Rua São João
      const saoJose = { ...lajinhaQuery, street: 'Rua São José' };
      const saoJoaoResult = jsonResponse({
        status: 'OK',
        results: [geocodeResult({ locationType: 'GEOMETRIC_CENTER', routeLong: 'Rua São João' })],
      });
      fetchSpy.mockResolvedValueOnce(saoJoaoResult).mockResolvedValueOnce(saoJoaoResult);
      await expect(service.confirmPartnerAddress(saoJose)).resolves.toBeNull();

      // 3. Rua A vs Rua B
      const ruaA = { ...lajinhaQuery, street: 'Rua A' };
      const ruaBResult = jsonResponse({
        status: 'OK',
        results: [geocodeResult({ locationType: 'GEOMETRIC_CENTER', routeLong: 'Rua B' })],
      });
      fetchSpy.mockResolvedValueOnce(ruaBResult).mockResolvedValueOnce(ruaBResult);
      await expect(service.confirmPartnerAddress(ruaA)).resolves.toBeNull();

      // 4. Rua Inexistente vs Rua Principal
      const inexistente = { ...lajinhaQuery, street: 'Rua Inexistente' };
      const principalResult = jsonResponse({
        status: 'OK',
        results: [geocodeResult({ locationType: 'GEOMETRIC_CENTER', routeLong: 'Rua Principal' })],
      });
      fetchSpy.mockResolvedValueOnce(principalResult).mockResolvedValueOnce(principalResult);
      await expect(service.confirmPartnerAddress(inexistente)).resolves.toBeNull();

      // 5. Cidade divergente (Manhuaçu vs Lajinha)
      const outraCidade = jsonResponse({
        status: 'OK',
        results: [
          geocodeResult({
            locationType: 'GEOMETRIC_CENTER',
            routeLong: 'Avenida Antônio Florêncio Alvim',
            city: 'Manhuaçu',
          }),
        ],
      });
      fetchSpy.mockResolvedValueOnce(outraCidade).mockResolvedValueOnce(outraCidade);
      await expect(service.confirmPartnerAddress(lajinhaQuery)).resolves.toBeNull();
    });

    it('propaga GoogleMapsTimeoutError e GoogleMapsApiError', async () => {
      config.get.mockReturnValue('fake-api-key');

      const abortErr = new Error('aborted');
      abortErr.name = 'AbortError';
      fetchSpy.mockRejectedValueOnce(abortErr);
      await expect(service.confirmPartnerAddress(lajinhaQuery)).rejects.toBeInstanceOf(
        GoogleMapsTimeoutError,
      );

      fetchSpy.mockResolvedValueOnce(
        jsonResponse({ status: 'REQUEST_DENIED', error_message: 'chave recusada' }),
      );
      await expect(service.confirmPartnerAddress(lajinhaQuery)).rejects.toBeInstanceOf(
        GoogleMapsApiError,
      );
    });
  });

  describe('reverseGeocode', () => {
    it('separa rua, numero, cidade, UF e CEP da coordenada final', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(
        jsonResponse({
          status: 'OK',
          results: [
            {
              formatted_address: 'Avenida Antonio Florencio Alvim, 205 - Lajinha - MG',
              address_components: [
                {
                  long_name: 'Avenida Antonio Florencio Alvim',
                  short_name: 'Av. Antonio Florencio Alvim',
                  types: ['route'],
                },
                { long_name: '205', short_name: '205', types: ['street_number'] },
                { long_name: 'Lajinha', short_name: 'Lajinha', types: ['locality'] },
                {
                  long_name: 'Minas Gerais',
                  short_name: 'MG',
                  types: ['administrative_area_level_1'],
                },
                { long_name: '36980-000', short_name: '36980-000', types: ['postal_code'] },
              ],
            },
          ],
        }),
      );

      await expect(service.reverseGeocode({ lat: -20.1509698, lng: -41.6146408 })).resolves.toEqual(
        {
          street: 'Avenida Antonio Florencio Alvim',
          number: '205',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980-000',
        },
      );

      const [requestUrl] = fetchSpy.mock.calls[0] as [URL, RequestInit];
      expect(requestUrl.searchParams.get('latlng')).toBe('-20.1509698,-41.6146408');
      expect(requestUrl.searchParams.get('language')).toBe('pt-BR');
    });

    it('usa o endereco formatado quando o Google nao separa a rua', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(
        jsonResponse({
          status: 'OK',
          results: [{ formatted_address: 'Estrada sem nome, Lajinha - MG, Brasil' }],
        }),
      );

      await expect(service.reverseGeocode({ lat: -20.15, lng: -41.61 })).resolves.toEqual({
        street: 'Estrada sem nome, Lajinha - MG, Brasil',
        number: null,
        city: null,
        state: null,
        zip: null,
      });
    });

    it('devolve null quando a coordenada nao possui endereco conhecido', async () => {
      config.get.mockReturnValue('fake-api-key');
      fetchSpy.mockResolvedValue(jsonResponse({ status: 'ZERO_RESULTS' }));

      await expect(service.reverseGeocode({ lat: -20.15, lng: -41.61 })).resolves.toBeNull();
    });
  });

  it('lança GoogleMapsNotConfiguredError quando não há chave configurada, sem chamar a API', async () => {
    config.get.mockReturnValue(undefined);

    await expect(service.getDistance(request)).rejects.toBeInstanceOf(GoogleMapsNotConfiguredError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('retorna distância em km e duração em minutos numa resposta válida', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(
      jsonResponse({ routes: [{ distanceMeters: 5200, duration: '630s' }] }),
    );

    const result = await service.getDistance(request);

    expect(result).toEqual({ distanceKm: 5.2, durationMinutes: 11 });
  });

  /**
   * O JSON do proto3 omite inteiro de valor padrao: uma rota de 0 m chega com
   * `duration: "0s"` e SEM `distanceMeters`. Tratar essa ausencia como resposta
   * invalida travou a conclusao de pedidos marcados em cima do ponto de coleta
   * — e nenhum raio adiantava, porque a recusa vinha antes de qualquer conta.
   */
  it('lê rota de zero metro, que o Google devolve sem o campo distanceMeters', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(jsonResponse({ routes: [{ duration: '0s' }] }));

    await expect(service.getDistance(request)).resolves.toEqual({
      distanceKm: 0,
      durationMinutes: 0,
    });
  });

  it('trata lista de rotas vazia como ausência de rota', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(jsonResponse({ routes: [] }));

    await expect(service.getDistance(request)).rejects.toThrow('sem rota válida');
  });

  it('a ausência de rota tem classe própria: é a única falha que fala do endereço', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(jsonResponse({ routes: [] }));

    const erro = await service.getDistance(request).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(GoogleMapsNoRouteError);
    // E continua sendo um GoogleMapsApiError, para quem já a tratava assim.
    expect(erro).toBeInstanceOf(GoogleMapsApiError);
  });

  /**
   * Rota presente e sem `duration` e defeito de contrato, nao ausencia de
   * caminho — e a mensagem precisa ser outra, porque quem chama decide pela
   * frase se vale tentar o mesmo trajeto de outra forma.
   */
  it('separa resposta incompleta de ausência de rota', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(jsonResponse({ routes: [{ distanceMeters: 1200 }] }));

    await expect(service.getDistance(request)).rejects.toThrow('veio incompleta');
  });

  it('envia a chave no header X-Goog-Api-Key e as coordenadas no corpo da requisição', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(
      jsonResponse({ routes: [{ distanceMeters: 1000, duration: '60s' }] }),
    );

    await service.getDistance(request);

    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('fake-api-key');
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      'routes.distanceMeters,routes.duration',
    );

    const body = JSON.parse(init.body as string);
    expect(body.origin.location.latLng).toEqual({ latitude: -23.55, longitude: -46.63 });
    expect(body.destination.location.latLng).toEqual({ latitude: -23.56, longitude: -46.64 });
    expect(body.travelMode).toBe('DRIVE');
  });

  it('aceita endereço em texto em vez de coordenadas (origem e destino independentes)', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(
      jsonResponse({ routes: [{ distanceMeters: 3000, duration: '300s' }] }),
    );

    await service.getDistance({
      origin: { address: 'Av. Paulista, 1000, São Paulo - SP' },
      destination: { lat: -23.56, lng: -46.64 },
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.origin).toEqual({ address: 'Av. Paulista, 1000, São Paulo - SP' });
    expect(body.destination.location.latLng).toEqual({ latitude: -23.56, longitude: -46.64 });
  });

  it('lança GoogleMapsApiError com a mensagem do Google quando o HTTP não é ok', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(
      jsonResponse(
        { error: { code: 403, message: 'API key not valid.', status: 'PERMISSION_DENIED' } },
        false,
        403,
      ),
    );

    await expect(service.getDistance(request)).rejects.toThrow('API key not valid.');
  });

  it('lança GoogleMapsApiError quando a resposta não tem rota (routes vazio)', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockResolvedValue(jsonResponse({ routes: [] }));

    await expect(service.getDistance(request)).rejects.toBeInstanceOf(GoogleMapsApiError);
  });

  it('lança GoogleMapsTimeoutError quando a requisição estoura o tempo (AbortError)', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockImplementation(() => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      return Promise.reject(error);
    });

    await expect(service.getDistance(request)).rejects.toBeInstanceOf(GoogleMapsTimeoutError);
  });

  it('lança GoogleMapsApiError numa falha de rede genérica', async () => {
    config.get.mockReturnValue('fake-api-key');
    fetchSpy.mockRejectedValue(new Error('network down'));

    await expect(service.getDistance(request)).rejects.toBeInstanceOf(GoogleMapsApiError);
  });

  describe('isolamento de chave por ambiente', () => {
    const originalAppEnv = process.env['APP_ENVIRONMENT'];

    afterEach(() => {
      if (originalAppEnv === undefined) {
        delete process.env['APP_ENVIRONMENT'];
      } else {
        process.env['APP_ENVIRONMENT'] = originalAppEnv;
      }
    });

    it('em Sandbox usa exclusivamente GOOGLE_MAPS_SANDBOX_API_KEY sem fallback para GOOGLE_MAPS_API_KEY', async () => {
      process.env['APP_ENVIRONMENT'] = 'sandbox';
      config.get.mockImplementation((key: string) =>
        key === 'GOOGLE_MAPS_API_KEY' ? 'prod-secret-key' : undefined,
      );

      await expect(service.getDistance(request)).rejects.toThrow('GOOGLE_MAPS_SANDBOX_API_KEY');
      expect(fetchSpy).not.toHaveBeenCalled();

      config.get.mockImplementation((key: string) => {
        if (key === 'GOOGLE_MAPS_SANDBOX_API_KEY') return 'sandbox-maps-key';
        if (key === 'GOOGLE_MAPS_API_KEY') return 'prod-secret-key';
        return undefined;
      });
      fetchSpy.mockResolvedValue(
        jsonResponse({ routes: [{ distanceMeters: 1500, duration: '120s' }] }),
      );

      await service.getDistance(request);
      const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('sandbox-maps-key');
    });

    it('em Produção usa GOOGLE_MAPS_API_KEY e ignora GOOGLE_MAPS_SANDBOX_API_KEY', async () => {
      process.env['APP_ENVIRONMENT'] = 'production';
      config.get.mockImplementation((key: string) => {
        if (key === 'GOOGLE_MAPS_SANDBOX_API_KEY') return 'sandbox-maps-key';
        return undefined;
      });

      await expect(service.getDistance(request)).rejects.toBeInstanceOf(GoogleMapsNotConfiguredError);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
