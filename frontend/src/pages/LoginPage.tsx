import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { LoginSchema, type LoginInput } from '@workflow/shared';
import { api } from '../lib/api';
import { setAuth } from '../hooks/useAuth';
import AuthLayout, { ChampMotDePasse, ChampTexte } from '../components/AuthLayout';

export default function LoginPage() {
    const navigate = useNavigate();
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginInput>({
        resolver: zodResolver(LoginSchema),
    });

    async function onSubmit(data: LoginInput) {
        try {
            const res = await api.post<{ token: string; user: { id: string; email: string } }>(
                '/auth/login', data
            );
            // Save token BEFORE navigation
            localStorage.setItem('token', res.token);
            localStorage.setItem('user', JSON.stringify(res.user));
            setAuth(res.user, res.token);
            window.location.href = '/dashboard';
        } catch (err) {
            toast.error((err as Error).message || 'Connexion échouée');
        }
    }

    return (
        <AuthLayout
            titre="Connexion"
            sousTitre="Accédez à vos automatisations"
            pied={<>Pas encore de compte ?{' '}<Link to="/register" className="text-indigo-700 hover:underline font-medium">S&apos;inscrire</Link></>}
        >
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
                <ChampTexte
                    id="email" label="Adresse email" type="email" placeholder="vous@example.com" autoComplete="email" autoFocus
                    erreur={errors.email?.message} {...register('email')}
                />
                <ChampMotDePasse
                    id="password" label="Mot de passe" placeholder="••••••••" autoComplete="current-password"
                    erreur={errors.password?.message} {...register('password')}
                />
                <button type="submit" disabled={isSubmitting} className="btn-primary w-full !py-2.5">
                    {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Connexion…</> : 'Se connecter'}
                </button>
            </form>
        </AuthLayout>
    );
}
