import { BullModule, BullRegistrar, getQueueToken } from '@nestjs/bullmq';
import { type DynamicModule, Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import { buildRedisConnectionOptions } from '../common/redis-connection';
import {
  assertValidRuntimeEnvironment,
  isBackgroundJobsEnabled,
  isRedisEnabled,
} from '../common/runtime-environment';

/**
 * Conexão do BullMQ com o Redis.
 *
 * A configuração vem de `buildRedisConnectionOptions()`, a mesma usada por
 * `LiveDriverPresenceService`, para que fila e presença nunca apontem para
 * Redis diferentes nem divirjam em autenticação/TLS (portão P0.4).
 *
 * Retenção de jobs: sem ela o BullMQ guarda PARA SEMPRE todo job concluído ou
 * falho. As varreduras de minuto em minuto (despacho, loja, presença) e uma
 * expiração por oferta encheram os 256 MB do Redis de produção em dois meses;
 * com a política `noeviction`, o Redis cheio recusa toda gravação, e nenhum
 * motoboy conseguia ficar Ativo (503 em `PUT /driver/presence`, 19/10/2026).
 * Vale também para os agendadores: `upsertJobScheduler` herda estas opções.
 *
 * Só por idade, nunca por quantidade: o corte por `count` do BullMQ apaga todo
 * o excedente num único script Lua, sem limite. Com histórico acumulado, isso
 * travou o Redis (`BUSY`) por ~30 s no deploy de 19/10. O corte por `age` apaga
 * no máximo 1000 jobs por conclusão, e o resto sai aos poucos.
 */
export const RETENCAO_DE_JOBS = {
  /** Concluído só serve para depurar o dia: até 24 h. */
  removeOnComplete: { age: 24 * 60 * 60 },
  /** Falho fica mais, para dar tempo de investigar: até 7 dias. */
  removeOnFail: { age: 7 * 24 * 60 * 60 },
} as const;

export function createDisabledSandboxQueue(name: string): Queue {
  const queueStub = {
    name,
    opts: {},
    add: async () => undefined,
    addBulk: async () => [],
    remove: async () => 0,
    getJob: async () => undefined,
    upsertJobScheduler: async () => undefined,
    removeJobScheduler: async () => false,
    close: async () => undefined,
    disconnect: async () => undefined,
  };
  return queueStub as unknown as Queue;
}

@Module({})
class ManagedQueueModule {}

export function registerManagedQueue(name: string): DynamicModule {
  const queueToken = getQueueToken(name);
  return {
    module: ManagedQueueModule,
    providers: [
      {
        provide: queueToken,
        useFactory: (): Queue => {
          if (!isRedisEnabled()) {
            return createDisabledSandboxQueue(name);
          }

          const queue = new Queue(name, {
            connection: {
              ...buildRedisConnectionOptions(),
              maxRetriesPerRequest: null,
            },
            defaultJobOptions: RETENCAO_DE_JOBS,
          });
          (queue as Queue & { onApplicationShutdown?: () => Promise<void> }).onApplicationShutdown =
            async () => {
              await queue.close();
            };
          return queue;
        },
      },
    ],
    exports: [queueToken],
  };
}

@Injectable()
class QueueBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(QueueBootstrapService.name);

  constructor(private readonly bullRegistrar: BullRegistrar) {}

  onModuleInit(): void {
    assertValidRuntimeEnvironment();
    if (!isBackgroundJobsEnabled()) {
      this.logger.log(
        'Modo Sandbox ativo: workers BullMQ e agendadores em background desabilitados (sem Redis externo).',
      );
      return;
    }

    this.bullRegistrar.register();
  }
}

@Module({
  imports: [
    BullModule.forRootAsync({
      extraOptions: { manualRegistration: true },
      useFactory: () => {
        if (!isRedisEnabled()) {
          return {} as never;
        }
        return {
          connection: {
            ...buildRedisConnectionOptions(),
            maxRetriesPerRequest: null,
          },
          defaultJobOptions: RETENCAO_DE_JOBS,
        };
      },
    }),
    BullModule.registerQueue(),
  ],
  providers: [QueueBootstrapService],
})
export class QueueModule {}
