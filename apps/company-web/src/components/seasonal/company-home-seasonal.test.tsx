import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { SEASONAL_HOLIDAY_METADATA, SEASONAL_HOLIDAY_THEMES } from '@motoboycity/validation';
import { CompanyHomeSeasonal } from './company-home-seasonal';

describe('CompanyHomeSeasonal', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('não renderiza nada quando não há tema ativo', () => {
    const { container } = render(
      <CompanyHomeSeasonal
        theme={{
          setting: 'NONE',
          activeTheme: null,
          animationsEnabled: true,
          customMessage: null,
        }}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it.each(SEASONAL_HOLIDAY_THEMES)('renderiza corretamente o tema %s', (holiday) => {
    const meta = SEASONAL_HOLIDAY_METADATA[holiday];
    render(
      <CompanyHomeSeasonal
        theme={{
          setting: holiday,
          activeTheme: holiday,
          animationsEnabled: true,
          customMessage: null,
        }}
      />,
    );

    expect(
      screen.getByRole('region', { name: `Tema comemorativo: ${meta.name}` }),
    ).toBeInTheDocument();
    expect(screen.getByText(meta.defaultTitle)).toBeInTheDocument();
    expect(screen.getByText(meta.defaultMessage)).toBeInTheDocument();
    expect(screen.getByTestId('seasonal-particles')).toBeInTheDocument();
  });

  it('mostra a mensagem personalizada do administrador e oculta partículas quando animações estão desligadas', () => {
    render(
      <CompanyHomeSeasonal
        theme={{
          setting: 'PASCOA',
          activeTheme: 'PASCOA',
          animationsEnabled: false,
          customMessage: 'Boa Páscoa para toda a equipe parceira!',
        }}
      />,
    );

    expect(screen.getByText('Boa Páscoa para toda a equipe parceira!')).toBeInTheDocument();
    expect(screen.queryByTestId('seasonal-particles')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pausar animações/ })).not.toBeInTheDocument();
  });

  it('permite pausar e reativar animações localmente na sessão', () => {
    render(
      <CompanyHomeSeasonal
        theme={{
          setting: 'NATAL',
          activeTheme: 'NATAL',
          animationsEnabled: true,
          customMessage: null,
        }}
      />,
    );

    expect(screen.getByTestId('seasonal-particles')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar animações' }));
    expect(screen.queryByTestId('seasonal-particles')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ativar animações' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ativar animações' }));
    expect(screen.getByTestId('seasonal-particles')).toBeInTheDocument();
  });
});
