import '@/styles/auth.scss'
import {LoginForm} from '@/components/loginForm'
import {safeNextPath} from '@/lib/routing/nextPath'

export default async function Page({searchParams}: { searchParams: Promise<{ next?: string }> }) {
    const {next} = await searchParams

    return (
        <div className="auth-page centered-page" data-page="auth">
            <LoginForm next={safeNextPath(next)}/>
        </div>
    )
}
