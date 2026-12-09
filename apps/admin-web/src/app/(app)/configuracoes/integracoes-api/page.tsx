'use client';

import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@motoboycity/api-client';
import type {
  AdminCompanyListItem,
  CreatePartnerApiKeyResult,
  PartnerApiKeyItem,
  RotatePartnerApiKeyResult,
} from '@motoboycity/types';
import type {
  CreatePartnerApiKeyPayload,
  RevokePartnerApiKeyPayload,
  RotatePartnerApiKeyPayload,
} from '@motoboycity/validation';
import { Building2, KeyRound, RefreshCw, Search, X } from 'lucide-react';
import { AdminPageHeader } from '@/components/layout/admin-page-header';
import { CreatePartnerKeyDialog } from '@/components/partner-keys/create-partner-key-dialog';
import {
  PartnerKeySecretDialog,
  type IssuedPartnerKeySecret,
} from '@/components/partner-keys/partner-key-secret-dialog';
import { PartnerKeysTable } from '@/components/partner-keys/partner-keys-table';
import { ActionFeedback } from '@/components/ui/action-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { QueryState } from '@/components/ui/query-state';
import {
  adminCompaniesApi,
  adminPartnerKeysApi,
  adminServiceTypesApi,
} from '@/lib/api-client';
import {
  filterAdminCompaniesForPartnerKeys,
  PARTNER_COMPANY_STATUS_LABEL,
  summarizePartnerKeys,
} from '@/lib/partner-api-keys';
import { useAdminRegionFilter } from '@/lib/region-filter';
import { session } from '@/lib/session';

const COMPANY_STATUS_BADGE_VARIANT: Record<
  AdminCompanyListItem['status'],
  'default' | 'outline' | 'destructive'
> = {
  ACTIVE: 'default',
  PENDING_APPROVAL: 'outline',
  SUSPENDED: 'destructive',
};

export default function PartnerApiIntegrationsPage() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  const { regionId, selectedRegion } = useAdminRegionFilter();

  const [search, setSearch] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [issuedKey, setIssuedKey] = useState<IssuedPartnerKeySecret | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const companiesQuery = useQuery({
    queryKey: ['admin', 'companies', { regionId: regionId || undefined }],
    queryFn: () =>
      adminCompaniesApi.list(token as string, {
        regionId: regionId || undefined,
      }),
    enabled: Boolean(token),
  });

  const serviceTypesQuery = useQuery({
    queryKey: ['admin', 'service-types'],
    queryFn: () => adminServiceTypesApi.list(token as string),
    enabled: Boolean(token),
  });

  const companies = useMemo(() => companiesQuery.data ?? [], [companiesQuery.data]);

  const filteredCompanies = useMemo(
    () => filterAdminCompaniesForPartnerKeys(companies, search),
    [companies, search],
  );

  const selectedCompany = useMemo(
    () => companies.find((company) => company.id === selectedCompanyId) ?? null,
    [companies, selectedCompanyId],
  );

  const partnerKeysQuery = useQuery({
    queryKey: ['admin', 'partner-keys', selectedCompany?.id ?? null],
    queryFn: () => adminPartnerKeysApi.list(token as string, selectedCompany!.id),
    enabled: Boolean(token) && Boolean(selectedCompany),
  });

  const serviceTypeNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const serviceType of serviceTypesQuery.data ?? []) {
      names[serviceType.id] = serviceType.name;
    }
    return names;
  }, [serviceTypesQuery.data]);

  const partnerKeys = useMemo(() => partnerKeysQuery.data ?? [], [partnerKeysQuery.data]);
  const summary = useMemo(() => summarizePartnerKeys(partnerKeys), [partnerKeys]);

  if (!token) {
    return (
      <p className="text-sm text-muted-foreground">
        Faça login como administrador para gerenciar as chaves da Partner API.
      </p>
    );
  }

  async function handleCreateKey(
    payload: CreatePartnerApiKeyPayload,
  ): Promise<CreatePartnerApiKeyResult> {
    if (!token || !selectedCompany) {
      throw new Error('Sessão ou empresa selecionada indisponível.');
    }
    const created = await adminPartnerKeysApi.create(token, selectedCompany.id, payload);
    await queryClient.invalidateQueries({
      queryKey: ['admin', 'partner-keys', selectedCompany.id],
    });
    return created;
  }

  function handleKeyCreated(result: CreatePartnerApiKeyResult) {
    if (!selectedCompany) return;
    setIssuedKey({
      kind: 'created',
      companyTradeName: selectedCompany.tradeName,
      key: result.key,
      apiKey: result.apiKey,
    });
    setActionNotice(`Chave "${result.key.name}" (${result.key.keyPrefix}) criada com sucesso.`);
  }

  async function handleRevokeKey(
    keyId: string,
    payload: RevokePartnerApiKeyPayload,
  ): Promise<PartnerApiKeyItem> {
    if (!token || !selectedCompany) {
      throw new Error('Sessão ou empresa selecionada indisponível.');
    }
    setBusyKeyId(keyId);
    try {
      const updated = await adminPartnerKeysApi.revoke(token, selectedCompany.id, keyId, payload);
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'partner-keys', selectedCompany.id],
      });
      return updated;
    } finally {
      setBusyKeyId(null);
    }
  }

  function handleKeyRevoked(updated: PartnerApiKeyItem) {
    setActionNotice(`Chave "${updated.name}" (${updated.keyPrefix}) revogada com sucesso.`);
  }

  async function handleRotateKey(
    keyId: string,
    payload: RotatePartnerApiKeyPayload,
  ): Promise<RotatePartnerApiKeyResult> {
    if (!token || !selectedCompany) {
      throw new Error('Sessão ou empresa selecionada indisponível.');
    }
    setBusyKeyId(keyId);
    try {
      const rotated = await adminPartnerKeysApi.rotate(token, selectedCompany.id, keyId, payload);
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'partner-keys', selectedCompany.id],
      });
      return rotated;
    } finally {
      setBusyKeyId(null);
    }
  }

  function handleKeyRotated(result: RotatePartnerApiKeyResult) {
    if (!selectedCompany) return;
    setIssuedKey({
      kind: 'rotated',
      companyTradeName: selectedCompany.tradeName,
      key: result.key,
      apiKey: result.apiKey,
    });
    setActionNotice(`Chave rotacionada com sucesso. Nova credencial: ${result.key.keyPrefix}.`);
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={KeyRound}
        eyebrow="Configurações · Partner API"
        title="Integrações API"
        description="Gerencie chaves de acesso da Partner API por empresa cadastrada, com emissão única, rotação atômica e revogação auditada."
        tone="settings"
        backHref="/configuracoes"
        backLabel="Voltar para Configurações"
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              Empresas cadastradas
            </CardTitle>
            <CardDescription>
              {selectedRegion
                ? `Filtro regional: ${selectedRegion.name} · ${filteredCompanies.length} exibida(s)`
                : `${filteredCompanies.length} empresa(s) encontrada(s)`}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar por nome, razão social, CNPJ ou cidade..."
                  className="pl-9"
                  aria-label="Buscar empresa cadastrada"
                />
              </div>
              {search && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSearch('')}
                  aria-label="Limpar busca de empresa"
                >
                  <X className="size-4" aria-hidden="true" />
                  Limpar
                </Button>
              )}
            </div>

            {companiesQuery.isLoading ? (
              <QueryState kind="loading" compact title="Carregando empresas..." />
            ) : companiesQuery.isError ? (
              <QueryState
                kind="error"
                compact
                title="Não foi possível listar empresas"
                description={
                  companiesQuery.error instanceof ApiError
                    ? companiesQuery.error.message
                    : 'Verifique sua conexão e tente novamente.'
                }
                onAction={() => void companiesQuery.refetch()}
              />
            ) : filteredCompanies.length === 0 ? (
              <QueryState
                kind="empty"
                compact
                title="Nenhuma empresa encontrada"
                description="Ajuste o termo de busca ou o filtro de cidade no topo."
              />
            ) : (
              <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
                {filteredCompanies.map((company) => {
                  const isSelected = company.id === selectedCompany?.id;
                  return (
                    <button
                      key={company.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedCompanyId(company.id);
                        setActionNotice(null);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelected
                          ? 'border-primary bg-admin-soft/75 shadow-sm ring-1 ring-primary/20'
                          : 'border-border/75 bg-card/70 hover:border-primary/30 hover:bg-admin-soft/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 font-semibold text-admin-deep">
                          {company.tradeName}
                        </span>
                        <Badge variant={COMPANY_STATUS_BADGE_VARIANT[company.status]}>
                          {PARTNER_COMPANY_STATUS_LABEL[company.status]}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {company.legalName}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {company.document} · {company.region.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-4">
          {!selectedCompany ? (
            <QueryState
              kind="empty"
              title="Selecione uma empresa"
              description="Escolha uma empresa cadastrada ao lado para consultar, emitir, rotacionar ou revogar chaves da Partner API."
            />
          ) : (
            <>
              <Card>
                <CardHeader className="gap-3 sm:flex sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{selectedCompany.tradeName}</CardTitle>
                      <Badge variant={COMPANY_STATUS_BADGE_VARIANT[selectedCompany.status]}>
                        {PARTNER_COMPANY_STATUS_LABEL[selectedCompany.status]}
                      </Badge>
                    </div>
                    <CardDescription>
                      {selectedCompany.legalName} · {selectedCompany.document} ·{' '}
                      {selectedCompany.region.name}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void partnerKeysQuery.refetch()}
                      disabled={partnerKeysQuery.isFetching}
                    >
                      <RefreshCw
                        className={`size-3.5 ${partnerKeysQuery.isFetching ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      Atualizar
                    </Button>
                    <CreatePartnerKeyDialog
                      company={selectedCompany}
                      serviceTypes={serviceTypesQuery.data ?? []}
                      onCreate={handleCreateKey}
                      onCreated={handleKeyCreated}
                      disabled={partnerKeysQuery.isLoading}
                    />
                  </div>
                </CardHeader>

                {partnerKeysQuery.data && (
                  <CardContent>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-xl border border-border/70 bg-muted/35 px-3 py-2">
                        <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                          Total
                        </p>
                        <p className="mt-0.5 text-lg font-semibold text-admin-deep">
                          {summary.total}
                        </p>
                      </div>
                      <div className="rounded-xl border border-primary/20 bg-admin-soft/45 px-3 py-2">
                        <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">
                          Ativas
                        </p>
                        <p className="mt-0.5 text-lg font-semibold text-admin-deep">
                          {summary.active}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border/70 bg-secondary/60 px-3 py-2">
                        <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                          Expiradas
                        </p>
                        <p className="mt-0.5 text-lg font-semibold text-foreground">
                          {summary.expired}
                        </p>
                      </div>
                      <div className="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2">
                        <p className="text-[11px] font-semibold tracking-wide text-destructive uppercase">
                          Revogadas
                        </p>
                        <p className="mt-0.5 text-lg font-semibold text-destructive">
                          {summary.revoked}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                )}
              </Card>

              {actionNotice && (
                <ActionFeedback tone="success" onDismiss={() => setActionNotice(null)}>
                  {actionNotice}
                </ActionFeedback>
              )}

              {serviceTypesQuery.isError && (
                <ActionFeedback tone="warning" compact>
                  Não foi possível carregar as modalidades de serviço; você ainda pode gerenciar
                  chaves sem modalidade padrão.
                </ActionFeedback>
              )}

              <Card>
                <CardContent className="p-0 sm:p-2">
                  {partnerKeysQuery.isLoading ? (
                    <div className="p-4">
                      <QueryState kind="loading" title="Carregando chaves da Partner API..." />
                    </div>
                  ) : partnerKeysQuery.isError ? (
                    <div className="p-4">
                      <QueryState
                        kind="error"
                        title="Não foi possível carregar as chaves"
                        description={
                          partnerKeysQuery.error instanceof ApiError
                            ? partnerKeysQuery.error.message
                            : 'Verifique sua conexão e tente novamente.'
                        }
                        onAction={() => void partnerKeysQuery.refetch()}
                      />
                    </div>
                  ) : (
                    <PartnerKeysTable
                      companyTradeName={selectedCompany.tradeName}
                      keys={partnerKeys}
                      serviceTypeNames={serviceTypeNames}
                      busyKeyId={busyKeyId}
                      onRevoke={handleRevokeKey}
                      onRevoked={handleKeyRevoked}
                      onRotate={handleRotateKey}
                      onRotated={handleKeyRotated}
                    />
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      <PartnerKeySecretDialog issuedKey={issuedKey} onClose={() => setIssuedKey(null)} />
    </div>
  );
}
