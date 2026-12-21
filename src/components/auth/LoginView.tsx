import React, { FormEvent, useState } from 'react';
import {
 Mail,
 Lock,
 Eye,
 EyeOff,
 Building2,
 ChevronRight,
 ArrowRight,
 ShieldCheck,
 AlertCircle,
 ArrowLeft,
} from 'lucide-react';
import { AuthLoginError, AvailableCompanyOption, LoginCredentials, LoginResult } from '../../hooks/useAuth';

export function resolveLoginErrorMessage(
  error: unknown,
  context: 'login' | 'company-selection' = 'login'
): string {
  if (error instanceof AuthLoginError) {
    if (error.status === 401) {
      return context === 'company-selection'
        ? 'Não foi possível validar suas credenciais para esta empresa. Verifique seu e-mail e senha.'
        : 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.';
    }

    if (error.status === 429) {
      if (error.retryAfterSeconds !== null && error.retryAfterSeconds > 0) {
        const minutes = Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
        return minutes === 1
          ? 'Muitas tentativas de login. Tente novamente em cerca de 1 minuto.'
          : `Muitas tentativas de login. Tente novamente em cerca de ${minutes} minutos.`;
      }
      return 'Muitas tentativas de login. Tente novamente em alguns minutos.';
    }

    if (error.status >= 500) {
      return 'Não conseguimos falar com o servidor agora. Tente novamente em alguns instantes.';
    }

    return context === 'company-selection'
      ? 'Não foi possível conectar à empresa selecionada. Tente novamente.'
      : 'Não foi possível concluir o login. Verifique seus dados e tente novamente.';
  }

  return 'Não conseguimos falar com o servidor. Verifique sua conexão e tente novamente.';
}

interface LoginViewProps {
 onLogin: (credentials: LoginCredentials) => Promise<LoginResult | void>;
}

export function LoginView({ onLogin }: LoginViewProps) {
 const [email, setEmail] = useState('');
 const [password, setPassword] = useState('');
 const [showPassword, setShowPassword] = useState(false);
 const [isSubmitting, setIsSubmitting] = useState(false);
 const [error, setError] = useState<string | null>(null);

 // Estado para fluxo multi-empresa pós-autenticação de credencial
 const [availableCompanies, setAvailableCompanies] = useState<AvailableCompanyOption[] | null>(null);

 const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
 event.preventDefault();
 if (isSubmitting) return;

 setError(null);
 setIsSubmitting(true);
 try {
 const result = await onLogin({ email, password });
 if (result && 'requiresCompanySelection' in result && result.requiresCompanySelection) {
 setAvailableCompanies(result.availableCompanies);
 }
 } catch (err) {
 setError(resolveLoginErrorMessage(err, 'login'));
 } finally {
 setIsSubmitting(false);
 }
 };

 const handleSelectCompany = async (company: AvailableCompanyOption) => {
 if (isSubmitting) return;

 setError(null);
 setIsSubmitting(true);
 try {
 await onLogin({ email, password, companyId: company.id });
 } catch (err) {
 setError(resolveLoginErrorMessage(err, 'company-selection'));
 } finally {
 setIsSubmitting(false);
 }
 };

 const handleBackToLogin = () => {
 setAvailableCompanies(null);
 setError(null);
 };

 return (
 <main className="min-h-screen bg-structure flex items-center justify-center p-4 sm:p-6 lg:p-8 relative overflow-hidden select-none">
 {/* Motivo vetorial automotivo sutil de fundo (estrada convergindo ao horizonte) */}
 <svg
 aria-hidden="true"
 className="pointer-events-none absolute inset-0 h-full w-full stroke-white/[0.06] select-none"
 viewBox="0 0 1440 900"
 fill="none"
 preserveAspectRatio="xMidYMid slice"
 >
 <defs>
 <linearGradient id="roadFade" x1="0%" y1="0%" x2="0%" y2="100%">
 <stop offset="0%" stopColor="white" stopOpacity="0.1" />
 <stop offset="100%" stopColor="white" stopOpacity="0.9" />
 </linearGradient>
 <mask id="roadMask">
 <rect width="1440" height="900" fill="url(#roadFade)" />
 </mask>
 </defs>

 <g mask="url(#roadMask)">
 {/* Linha do horizonte */}
 <line x1="0" y1="500" x2="1440" y2="500" strokeWidth="1" strokeDasharray="4 8" opacity="0.3" />

 {/* Bordas externas da rodovia convergindo ao centro */}
 <path d="M -160 920 L 610 500" strokeWidth="1.5" opacity="0.5" />
 <path d="M 1600 920 L 830 500" strokeWidth="1.5" opacity="0.5" />

 {/* Faixas de acostamento e guias */}
 <path d="M 120 920 L 650 500" strokeWidth="1" opacity="0.35" />
 <path d="M 1320 920 L 790 500" strokeWidth="1" opacity="0.35" />

 {/* Faixas intermediárias da pista */}
 <path d="M 400 920 L 685 500" strokeWidth="1" strokeDasharray="16 16" opacity="0.3" />
 <path d="M 1040 920 L 755 500" strokeWidth="1" strokeDasharray="16 16" opacity="0.3" />

 {/* Faixa central pontilhada com perspectiva */}
 <line x1="720" y1="510" x2="720" y2="530" strokeWidth="1.5" opacity="0.25" />
 <line x1="720" y1="545" x2="720" y2="575" strokeWidth="2" opacity="0.35" />
 <line x1="720" y1="600" x2="720" y2="650" strokeWidth="2.5" opacity="0.45" />
 <line x1="720" y1="685" x2="720" y2="765" strokeWidth="3" opacity="0.6" />
 <line x1="720" y1="810" x2="720" y2="920" strokeWidth="3.5" opacity="0.75" />

 {/* Arcos aerodinâmicos laterais sutis */}
 <path d="M -80 780 C 350 760, 520 620, 670 500" strokeWidth="1" opacity="0.2" />
 <path d="M 1520 780 C 1090 760, 920 620, 770 500" strokeWidth="1" opacity="0.2" />
 </g>
 </svg>

 <section
 className="w-full max-w-md rounded-2xl border border-structure-border bg-surface-raised p-8 sm:p-10 shadow-modal relative z-10 transition-all duration-200"
 aria-labelledby="login-title"
 >
 {/* Logo / Header */}
 <div className="mb-7">
 <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-action-primary/10 border border-border text-accent-text text-xs font-semibold tracking-wider uppercase mb-3.5">
 <ShieldCheck className="w-3.5 h-3.5" />
 <span>AutoERP V2</span>
 </div>

 {!availableCompanies ? (
 <>
 <h1 id="login-title" className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
 Acesse sua conta
 </h1>
 <p className="mt-2 text-sm text-graphite-400">
 Entre com seu e-mail e senha para acessar a plataforma.
 </p>
 </>
 ) : (
 <>
 <div className="flex items-center gap-2 mb-1">
 <button
 type="button"
 onClick={handleBackToLogin}
 disabled={isSubmitting}
 className="p-1 -ml-1 text-graphite-400 hover:text-white rounded-lg transition-colors focus:outline-none focus:ring-2 focus-visible:outline-focus-ring"
 aria-label="Voltar para login"
 >
 <ArrowLeft className="w-5 h-5" />
 </button>
 <h1 id="login-title" className="text-2xl font-extrabold text-white tracking-tight">
 Selecione a empresa
 </h1>
 </div>
 <p className="mt-1 text-sm text-graphite-400">
 Seu usuário possui acesso a mais de uma locadora. Escolha qual deseja acessar:
 </p>
 </>
 )}
 </div>

 {/* Mensagem de Erro Global */}
 {error && (
 <div
 role="alert"
 className="mb-5 flex items-start gap-2.5 p-3.5 rounded-xl border border-error-border bg-action-destructive/10 text-error-text text-sm animate-fadeIn"
 >
 <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-error-text" />
 <span className="leading-snug">{error}</span>
 </div>
 )}

 {/* Etapa 1: Formulário Principal (Email e Senha) */}
 {!availableCompanies ? (
 <form className="space-y-4 sm:space-y-5" onSubmit={handleSubmit} autoComplete="on">
 <div>
 <label className="block text-xs font-medium uppercase tracking-wider text-graphite-300 mb-1.5" htmlFor="login-email">
 E-mail corporativo
 </label>
 <div className="relative">
 <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-graphite-500">
 <Mail className="w-4 h-4" />
 </div>
 <input
 id="login-email"
 name="email"
 type="email"
 value={email}
 onChange={(event) => setEmail(event.target.value)}
 autoComplete="username"
 autoCapitalize="none"
 spellCheck={false}
 placeholder="seu.email@empresa.com.br"
 required
 disabled={isSubmitting}
 className="w-full rounded-xl border border-graphite-700/80 bg-graphite-950/70 pl-10 pr-3.5 py-2.5 text-white placeholder-graphite-500 outline-none transition-all focus:border-border focus:ring-2 focus-visible:outline-focus-ring disabled:bg-graphite-950/30 disabled:opacity-50 text-sm"
 />
 </div>
 </div>

 <div>
 <label className="block text-xs font-medium uppercase tracking-wider text-graphite-300 mb-1.5" htmlFor="login-password">
 Senha de acesso
 </label>
 <div className="relative">
 <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-graphite-500">
 <Lock className="w-4 h-4" />
 </div>
 <input
 id="login-password"
 name="password"
 type={showPassword ? 'text' : 'password'}
 value={password}
 onChange={(event) => setPassword(event.target.value)}
 autoComplete="current-password"
 placeholder="••••••••••••"
 required
 disabled={isSubmitting}
 className="w-full rounded-xl border border-graphite-700/80 bg-graphite-950/70 pl-10 pr-10 py-2.5 text-white placeholder-graphite-500 outline-none transition-all focus:border-border focus:ring-2 focus-visible:outline-focus-ring disabled:bg-graphite-950/30 disabled:opacity-50 text-sm"
 />
 <button
 type="button"
 onClick={() => setShowPassword((prev) => !prev)}
 disabled={isSubmitting}
 aria-label={showPassword ? 'Ocultar senha' : 'Ver senha'}
 className="absolute inset-y-0 right-0 pr-3 flex items-center text-graphite-400 hover:text-graphite-200 transition-colors focus:outline-none"
 >
 {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
 </button>
 </div>
 </div>

 <button
 type="submit"
 disabled={isSubmitting}
 className="w-full mt-2 rounded-xl bg-action-primary hover:bg-action-primary-hover active:bg-action-primary text-on-action-primary font-semibold py-2.5 px-4 shadow-lg shadow-modal transition-all duration-150 flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60 text-sm group"
 >
 {isSubmitting ? (
 <>
 <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
 <span>Autenticando...</span>
 </>
 ) : (
 <>
 <span>Entrar no AutoERP</span>
 <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
 </>
 )}
 </button>
 </form>
 ) : (
 /* Etapa 2: Seleção de Empresa Multi-Tenant */
 <div className="space-y-2.5">
 {availableCompanies.map((company) => (
 <button
 key={company.id}
 type="button"
 onClick={() => handleSelectCompany(company)}
 disabled={isSubmitting}
 className="w-full p-3.5 rounded-xl border border-graphite-800 bg-graphite-950/50 hover:bg-graphite-800/80 hover:border-border text-left transition-all duration-150 flex items-center justify-between group focus:outline-none focus:ring-2 focus-visible:outline-focus-ring disabled:opacity-50"
 >
 <div className="flex items-center gap-3 min-w-0">
 <div className="p-2 rounded-lg bg-action-primary/10 text-accent-text border border-border group-hover:bg-action-primary/20 transition-colors shrink-0">
 <Building2 className="w-4 h-4" />
 </div>
 <div className="min-w-0">
 <span className="text-sm font-semibold text-white block truncate">
 {company.tradeName || company.name}
 </span>
 <span className="text-xs text-graphite-400 block truncate">
 CNPJ: {company.document}
 </span>
 </div>
 </div>
 <ChevronRight className="w-4 h-4 text-graphite-500 group-hover:text-accent-text group-hover:translate-x-0.5 transition-all shrink-0 ml-2" />
 </button>
 ))}

 <button
 type="button"
 onClick={handleBackToLogin}
 disabled={isSubmitting}
 className="w-full mt-4 py-2 text-xs font-medium text-graphite-400 hover:text-white transition-colors"
 >
 Entrar com outra conta
 </button>
 </div>
 )}

 {/* Rodapé de Confiança e Segurança */}
 <div className="mt-8 pt-6 border-t border-graphite-800/80 flex items-center justify-center gap-2 text-xs text-graphite-500">
 <Lock className="w-3.5 h-3.5 text-graphite-500" />
 <span>Conexão criptografada ponta a ponta</span>
 </div>
 </section>
 </main>
 );
}
