import { create } from 'zustand'
import type { UserProfile } from '@/types/community'
import type { AccountUser } from '@/services/account-service'
import {
  ensurePersistedString,
  readPersistedState,
  writePersistedState
} from '@/utils/persistence'
import { setRuntimeLanguage } from '@/i18n/runtime'

const USER_PROFILE_STORAGE_KEY = 'pixeldoodle:user-profile'
const USER_ID_STORAGE_KEY = 'pixeldoodle:user-id'

export type AppLanguage = 'zh-CN' | 'en'

interface PersistedUserProfile extends UserProfile {
  isLoggedIn: boolean
  username: string
  email: string
  phone: string
  avatarPath: string
  language: AppLanguage
}

function createDefaultProfile(): PersistedUserProfile {
  const id = ensurePersistedString(USER_ID_STORAGE_KEY, 'user')
  const nickname = `像素玩家${id.slice(-4)}`

  return {
    id,
    nickname,
    avatarSeed: nickname,
    bio: '用 DIY拼豆生成拼豆图案',
    autoShareToCommunity: false,
    isLoggedIn: false,
    username: '',
    email: '',
    phone: '',
    avatarPath: '',
    language: 'zh-CN'
  }
}

const persistedProfile = readPersistedState<Partial<PersistedUserProfile> | null>(
  USER_PROFILE_STORAGE_KEY,
  null
)

const initialProfile: PersistedUserProfile = {
  ...createDefaultProfile(),
  ...persistedProfile
}

function persist(profile: PersistedUserProfile) {
  writePersistedState(USER_PROFILE_STORAGE_KEY, profile)
}

export interface UserStoreState extends PersistedUserProfile {
  applyAuthenticatedUser: (user: AccountUser) => void
  logout: () => void
  deactivate: () => void
  setNickname: (nickname: string) => void
  setBio: (bio: string) => void
  setEmail: (email: string) => void
  setPhone: (phone: string) => void
  setAvatarPath: (path: string) => void
  setLanguage: (language: AppLanguage) => void
  setAutoShareToCommunity: (enabled: boolean) => void
}

export const useUserStore = create<UserStoreState>((set, get) => ({
  ...initialProfile,
  applyAuthenticatedUser: (user) => set(() => {
    const nextProfile: PersistedUserProfile = {
      ...get(),
      id: user.id,
      isLoggedIn: true,
      username: user.username,
      nickname: user.nickname,
      avatarSeed: user.nickname,
      avatarPath: user.avatar_url || get().avatarPath,
      email: user.email,
      phone: user.phone
    }
    persist(nextProfile)
    return nextProfile
  }),
  logout: () => set(() => {
    const nextProfile: PersistedUserProfile = {
      ...get(),
      isLoggedIn: false
    }
    persist(nextProfile)
    return nextProfile
  }),
  deactivate: () => set(() => {
    const nextProfile = createDefaultProfile()
    persist(nextProfile)
    return nextProfile
  }),
  setNickname: (nickname) => {
    const nextNickname = nickname.trim() || createDefaultProfile().nickname
    set(() => {
      const nextProfile: PersistedUserProfile = {
        ...get(),
        nickname: nextNickname,
        avatarSeed: nextNickname
      }
      persist(nextProfile)
      return nextProfile
    })
  },
  setBio: (bio) =>
    set(() => {
      const nextProfile: PersistedUserProfile = {
        ...get(),
        bio: bio.trim()
      }
      persist(nextProfile)
      return nextProfile
    }),
  setEmail: (email) => set(() => {
    const nextProfile: PersistedUserProfile = { ...get(), email: email.trim() }
    persist(nextProfile)
    return nextProfile
  }),
  setPhone: (phone) => set(() => {
    const nextProfile: PersistedUserProfile = { ...get(), phone: phone.trim() }
    persist(nextProfile)
    return nextProfile
  }),
  setAvatarPath: (avatarPath) => set(() => {
    const nextProfile: PersistedUserProfile = { ...get(), avatarPath }
    persist(nextProfile)
    return nextProfile
  }),
  setLanguage: (language) => set(() => {
    setRuntimeLanguage(language)
    const nextProfile: PersistedUserProfile = { ...get(), language }
    persist(nextProfile)
    return nextProfile
  }),
  setAutoShareToCommunity: (enabled) =>
    set(() => {
      const nextProfile: PersistedUserProfile = {
        ...get(),
        autoShareToCommunity: enabled
      }
      persist(nextProfile)
      return nextProfile
    })
}))
