import { createBrowserRouter } from 'react-router'

import { RootLayout } from '@/app/root-layout'
import { HomePage } from '@/app/routes/home-page'
import { NotFoundPage } from '@/app/routes/not-found-page'
import { RouteErrorPage } from '@/app/routes/route-error-page'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { RequireAuth, RequireGuest } from '@/features/auth/guards'
import { AuthCallbackPage } from '@/features/auth/routes/auth-callback-page'
import { ForgotPasswordPage } from '@/features/auth/routes/forgot-password-page'
import { LoginPage } from '@/features/auth/routes/login-page'
import { SignupPage } from '@/features/auth/routes/signup-page'

// La parte autenticada se carga bajo demanda (`lazy`): la pantalla de inicio de sesión no descarga
// el sidebar, los selectores ni la librería de teléfonos.
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoader />,
    children: [
      { path: '/', element: <HomePage /> },
      // Catálogo del sistema de diseño: solo en desarrollo (en producción esta rama no existe en el build).
      ...(import.meta.env.DEV
        ? [
            {
              path: '/design-preview',
              lazy: async () => ({
                Component: (await import('@/app/routes/design-preview-page')).DesignPreviewPage,
              }),
            },
          ]
        : []),
      // Enlaces de los correos (confirmación y recuperación): con o sin sesión.
      { path: '/auth/confirmar', element: <AuthCallbackPage /> },
      // Aviso de privacidad y Términos y condiciones: públicos, con o sin sesión.
      {
        path: '/privacidad',
        lazy: async () => ({
          Component: (await import('@/features/legal/routes/privacy-page')).PrivacyPage,
        }),
      },
      {
        path: '/terminos',
        lazy: async () => ({
          Component: (await import('@/features/legal/routes/terms-page')).TermsPage,
        }),
      },
      // Liga pública de la cotización (/cotizacion#<token>): la abre el cliente del negocio, sin cuenta.
      {
        path: '/cotizacion',
        lazy: async () => ({
          Component: (await import('@/features/quotes/routes/public-quote-page')).PublicQuotePage,
        }),
      },
      // "Te invitaron a…": con o sin sesión (sin sesión pide iniciar sesión o crear la cuenta).
      {
        path: '/invitacion',
        lazy: async () => ({
          Component: (await import('@/features/team/routes/accept-invitation-page'))
            .AcceptInvitationPage,
        }),
      },
      {
        element: <RequireGuest />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/registro', element: <SignupPage /> },
          { path: '/recuperar', element: <ForgotPasswordPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/restablecer',
            lazy: async () => ({
              Component: (await import('@/features/auth/routes/reset-password-page'))
                .ResetPasswordPage,
            }),
          },
          // Exportar los datos de un negocio sin aceptar los términos (Owner y Admin): quien rechaza una
          // versión nueva puede llevarse sus datos y cancelar (Términos, secciones 5 y 11).
          {
            path: '/exportar/:orgId',
            lazy: async () => ({
              Component: (await import('@/features/data-export/routes/standalone-export-page'))
                .StandaloneExportPage,
            }),
          },
          // Antes de entrar a la app hay que aceptar la versión vigente de los Términos y condiciones
          // (no en /restablecer, /exportar ni /invitacion).
          {
            lazy: async () => ({
              Component: (await import('@/features/legal/components/require-terms-accepted'))
                .RequireTermsAccepted,
            }),
            children: [
              {
                path: '/app',
                lazy: async () => ({
                  Component: (await import('@/features/organizations/routes/app-index-page'))
                    .AppIndexPage,
                }),
              },
              {
                path: '/app/nuevo',
                lazy: async () => ({
                  Component: (
                    await import('@/features/organizations/routes/create-organization-page')
                  ).CreateOrganizationPage,
                }),
              },
              {
                path: '/app/:orgId',
                lazy: async () => ({
                  Component: (await import('@/features/organizations/routes/organization-layout'))
                    .OrganizationLayout,
                }),
                children: [
                  {
                    index: true,
                    lazy: async () => ({
                      Component: (await import('@/features/dashboard/routes/dashboard-page'))
                        .DashboardPage,
                    }),
                  },
                  {
                    path: 'como-empezar',
                    lazy: async () => ({
                      Component: (await import('@/features/onboarding/routes/getting-started-page'))
                        .GettingStartedPage,
                    }),
                  },
                  {
                    path: 'contactos',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contacts-page'))
                        .ContactsPage,
                    }),
                  },
                  {
                    path: 'contactos/nuevo',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contact-new-page'))
                        .ContactNewPage,
                    }),
                  },
                  {
                    path: 'contactos/papelera',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contacts-trash-page'))
                        .ContactsTrashPage,
                    }),
                  },
                  {
                    path: 'contactos/importar',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contact-import-page'))
                        .ContactImportPage,
                    }),
                  },
                  {
                    path: 'contactos/:contactId',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contact-detail-page'))
                        .ContactDetailPage,
                    }),
                  },
                  {
                    path: 'contactos/:contactId/editar',
                    lazy: async () => ({
                      Component: (await import('@/features/contacts/routes/contact-edit-page'))
                        .ContactEditPage,
                    }),
                  },
                  {
                    path: 'oportunidades',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/leads-board-page'))
                        .LeadsBoardPage,
                    }),
                  },
                  {
                    path: 'oportunidades/lista',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/leads-list-page'))
                        .LeadsListPage,
                    }),
                  },
                  {
                    path: 'oportunidades/nueva',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/lead-new-page'))
                        .LeadNewPage,
                    }),
                  },
                  {
                    path: 'oportunidades/papelera',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/leads-trash-page'))
                        .LeadsTrashPage,
                    }),
                  },
                  {
                    path: 'oportunidades/:leadId',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/lead-detail-page'))
                        .LeadDetailPage,
                    }),
                  },
                  {
                    path: 'oportunidades/:leadId/editar',
                    lazy: async () => ({
                      Component: (await import('@/features/leads/routes/lead-edit-page'))
                        .LeadEditPage,
                    }),
                  },
                  {
                    path: 'tareas',
                    lazy: async () => ({
                      Component: (await import('@/features/tasks/routes/tasks-page')).TasksPage,
                    }),
                  },
                  {
                    path: 'seguimientos',
                    lazy: async () => ({
                      Component: (await import('@/features/follow-ups/routes/follow-ups-page'))
                        .FollowUpsPage,
                    }),
                  },
                  {
                    path: 'equipo',
                    lazy: async () => ({
                      Component: (await import('@/features/team/routes/team-page')).TeamPage,
                    }),
                  },
                  {
                    path: 'configuracion',
                    lazy: async () => ({
                      Component: (await import('@/features/settings/routes/settings-layout'))
                        .SettingsLayout,
                    }),
                    children: [
                      {
                        index: true,
                        lazy: async () => ({
                          Component: (await import('@/features/settings/routes/settings-layout'))
                            .SettingsIndexRedirect,
                        }),
                      },
                      {
                        path: 'negocio',
                        lazy: async () => ({
                          Component: (
                            await import('@/features/settings/routes/business-settings-page')
                          ).BusinessSettingsPage,
                        }),
                      },
                      {
                        path: 'embudo',
                        lazy: async () => ({
                          Component: (
                            await import('@/features/settings/routes/pipeline-settings-page')
                          ).PipelineSettingsPage,
                        }),
                      },
                      {
                        path: 'mensajes',
                        lazy: async () => ({
                          Component: (
                            await import('@/features/message-templates/routes/message-templates-page')
                          ).MessageTemplatesPage,
                        }),
                      },
                      {
                        path: 'preferencias',
                        lazy: async () => ({
                          Component: (await import('@/features/settings/routes/preferences-page'))
                            .PreferencesPage,
                        }),
                      },
                      {
                        path: 'plan',
                        lazy: async () => ({
                          Component: (await import('@/features/settings/routes/plan-page'))
                            .PlanPage,
                        }),
                      },
                      {
                        path: 'exportar',
                        lazy: async () => ({
                          Component: (
                            await import('@/features/data-export/routes/data-export-page')
                          ).DataExportPage,
                        }),
                      },
                      {
                        path: 'bitacora',
                        lazy: async () => ({
                          Component: (await import('@/features/settings/routes/audit-log-page'))
                            .AuditLogPage,
                        }),
                      },
                      {
                        path: 'integraciones',
                        lazy: async () => ({
                          Component: (await import('@/features/settings/routes/integrations-page'))
                            .IntegrationsPage,
                        }),
                      },
                    ],
                  },
                  {
                    path: 'perfil',
                    lazy: async () => ({
                      Component: (await import('@/features/profile/routes/profile-page'))
                        .ProfilePage,
                    }),
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
