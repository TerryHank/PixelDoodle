import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requestJsonMock } = vi.hoisted(() => ({
  requestJsonMock: vi.fn()
}))

vi.mock('../http', () => ({ requestJson: requestJsonMock }))
vi.mock('../env', () => ({ getApiBaseUrl: () => 'https://api.example.com' }))
import {
  addCommunityComment,
  getCommunityDownloadUrl,
  getCommunityPostDetail,
  listCommunityPosts,
  publishCommunityPost
} from '../community-service'

describe('community service shutdown boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requestJsonMock.mockResolvedValue({})
  })

  it('blocks every public community operation in both app builds', async () => {
    await expect(listCommunityPosts()).rejects.toThrow('公开社区服务已下线')
    await expect(getCommunityPostDetail(7)).rejects.toThrow('公开社区服务已下线')
    await expect(publishCommunityPost({ title: 'blocked' } as never)).rejects.toThrow(
      '公开社区服务已下线'
    )
    await expect(addCommunityComment(7, {
      author_id: 'u1',
      author_nickname: 'Maker',
      author_avatar_seed: 'maker',
      content: 'blocked'
    })).rejects.toThrow('公开社区服务已下线')
    expect(() => getCommunityDownloadUrl(7, 'json')).toThrow('公开社区服务已下线')
    expect(requestJsonMock).not.toHaveBeenCalled()
  })
})
