/**
 * 资料编辑（`M-02`）—— `P4` 骨架的页面级装配（P2C-06）
 *
 * ## 三件必须先说清的事
 * 1. **端点是 `PATCH`**：页面清单写 `PUT /api/users/me` 与 `POST /api/users/me/avatar`，
 *    实际是 **`PATCH /api/users/me`** 与 **`PATCH /api/users/me/avatar`**（`routes/users.js:297,351`）。
 * 2. **服务端没有长度上限**（`PATCH /api/users/me` 只 trim）→ `maxLength` 由**本页注入**
 *    （⛔ 不指望服务端拦：不拦就会以 500 收场）。
 * 3. **头像本轮不可用**：选图要 `expo-image-picker`，而它**不在依赖准入清单**里（宪法 3.4）。
 *    所以头像字段照常渲染（`kind:'custom'` + `C20 MediaPicker`），但**不注入 `onPick`**、
 *    按钮不可用并说明原因；本次提交**只提交文本字段**，头像上传路径登记为缺口（⛔ 不假装能做）。
 *
 * ⛔ 本页**不自己包 `Screen`**：`K01 Form` 内部已经渲染了那唯一的容器
 *   （再包一层就是第二个安全区容器，宪法 17.1-S2）—— 与 `PublishFormHost` 同一处理。
 */

import * as React from 'react';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';

import { Form, useForm, type FormLabels } from '@/components/ui/Form';
import type { FormFieldDescriptor } from '@/components/ui/FormField';
import { MediaPicker } from '@/components/ui/MediaPicker';
import { Select } from '@/components/ui/Select';
import { AcademicPicker, type AcademicOption, type AcademicValue } from './AcademicPicker';
import { getAcademicColleges } from '../../../../shared/api/users';
import { Screen } from '@/components/ui/Screen';
import { useI18n } from '@/i18n';
import { updateAvatar, updateProfileInfo } from '../../../../shared/api/users';
import { normalizeProfile } from './profile';
import { useMeProfile } from './useMeProfile';

/** 昵称/学院/专业的上限由**页面**给（服务端不拦） */
export const PROFILE_MAX_LENGTH = 40;

const TEXT_FIELDS: readonly FormFieldDescriptor[] = [
  { kind: 'text', name: 'nickname', labelKey: 'me.edit.nickname', maxLength: PROFILE_MAX_LENGTH, required: true },
  { kind: 'text', name: 'college', labelKey: 'me.edit.college', maxLength: PROFILE_MAX_LENGTH },
  { kind: 'text', name: 'grade', labelKey: 'me.edit.grade', maxLength: PROFILE_MAX_LENGTH },
  { kind: 'text', name: 'major', labelKey: 'me.edit.major', maxLength: PROFILE_MAX_LENGTH },
];

const VISIBILITY_FIELDS: readonly FormFieldDescriptor[] = [
  { kind: 'switch', name: 'show_college', labelKey: 'me.edit.showCollege' },
  { kind: 'switch', name: 'show_grade', labelKey: 'me.edit.showGrade' },
  { kind: 'switch', name: 'show_major', labelKey: 'me.edit.showMajor' },
];

/** 资料载荷 → 表单初始值（缺字段给空串/true，⛔ 不出现 undefined） */
export function profileToFormValues(payload: unknown): Record<string, unknown> {
  const profile = normalizeProfile(payload);
  const raw = (payload ?? {}) as Record<string, unknown>;
  return {
    nickname: profile.displayName ?? '',
    college: profile.college ?? '',
    grade: profile.grade ?? '',
    major: profile.major ?? '',
    show_college: raw.show_college !== false,
    show_grade: raw.show_grade !== false,
    show_major: raw.show_major !== false,
  };
}

/** 提交体：⛔ 不带 `undefined`（服务端只认这些字段，多传会被忽略但不该赌） */
export function formValuesToProfileBody(values: Record<string, unknown>): Record<string, unknown> {
  return {
    nickname: String(values.nickname ?? '').trim(),
    college: String(values.college ?? ''),
    grade: String(values.grade ?? ''),
    major: String(values.major ?? ''),
    show_college: values.show_college === true,
    show_grade: values.show_grade === true,
    show_major: values.show_major === true,
  };
}

type AvatarCandidate = { uri?: unknown; mimeType?: unknown; sizeBytes?: unknown };
type AvatarUploadFile = { uri: string; name: string; type: string };

/** Native FormData accepts this shape on iOS and Android; remote URLs are never uploaded as user files. */
export function avatarUploadFile(value: unknown): AvatarUploadFile | null {
  const image = value as AvatarCandidate | null;
  if (!image || typeof image.uri !== 'string' || !/^(file:|content:)/.test(image.uri)) return null;
  if (typeof image.mimeType !== 'string' || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(image.mimeType)) return null;
  const extension = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType.slice('image/'.length);
  return { uri: image.uri, name: `avatar.${extension}`, type: image.mimeType };
}

/** 资料里带学院目录身份才启用选择器；老后端返回 null。 */
export function readAcademic(payload: unknown): AcademicValue | null {
  const raw = payload as { academicIdentity?: { available?: unknown }; collegeId?: unknown; programmeId?: unknown } | null;
  if (raw?.academicIdentity?.available !== true) return null;
  return {
    collegeId: typeof raw.collegeId === 'string' ? raw.collegeId : '',
    programmeId: typeof raw.programmeId === 'string' ? raw.programmeId : '',
  };
}

/** 用选择器时改交标识；⛔ 不再带旧的学院 / 专业文字（服务端按目录写名称）。 */
export function withAcademic(body: Record<string, unknown>, value: AcademicValue | null): Record<string, unknown> {
  if (value === null) return body;
  const { college: _college, major: _major, ...rest } = body;
  return value.collegeId ? { ...rest, collegeId: value.collegeId, programmeId: value.programmeId || null } : rest;
}

export function gradeOptions(current: string, now = new Date()): { value: string; label: string }[] {
  const years = Array.from({ length: 8 }, (_, index) => String(now.getFullYear() + 1 - index));
  // 老资料里的自由文本照常可选
  if (current && !years.includes(current)) years.unshift(current);
  return years.map(year => ({ value: year, label: year }));
}

export function EditProfileScreen(): React.ReactElement {
  /**
   * 资料取数复用「我的」的**同一个** query（阶段2-03）：
   * 缓存命中时本页零请求；未命中时由 hook 发一次，⛔ 不再有第二个取数点。
   * 取数失败仍允许进空表单（原兜底），否则弱网时用户连资料都改不了。
   */
  const me = useMeProfile();
  // 学院目录：拿得到才用选择器，否则保留文本框
  const [colleges, setColleges] = React.useState<readonly AcademicOption[] | null>(null);
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const rows = (await getAcademicColleges()) as AcademicOption[];
        if (alive) setColleges(Array.isArray(rows) ? rows : []);
      } catch { if (alive) setColleges([]); }
    })();
    return () => { alive = false; };
  }, []);
  const initial = React.useMemo(() => {
    if (me.raw !== null) return profileToFormValues(me.raw);
    return me.failed ? profileToFormValues(null) : null;
  }, [me.raw, me.failed]);

  // 资料没回来就**不挂表单**：`useForm` 的初始值只在首次渲染取（`Form.tsx:292-293`），
  // 早挂会把空值当初始值 —— 用户一提交就把昵称清空。
  if (initial === null || colleges === null) {
    return <Screen testID="screen-me-edit" titleKey="me.edit.title" bottomMode="none" />;
  }

  return (
    <EditProfileForm
      colleges={colleges}
      academic={readAcademic(me.raw)}
      initial={initial}
      initialAvatarUri={me.profile?.avatarUri ?? null}
      invalidate={me.invalidate}
    />
  );
}

/** 表单本体：**只在资料就绪后挂载一次**，初始值因此是真实的（阶段2-03） */
function EditProfileForm({
  colleges,
  academic,
  initial,
  initialAvatarUri,
  invalidate,
}: {
  colleges: readonly AcademicOption[];
  academic: AcademicValue | null;
  initial: Record<string, unknown>;
  initialAvatarUri: string | null;
  invalidate: () => Promise<void>;
}): React.ReactElement {
  const { t } = useI18n();
  const router = useRouter();
  const [avatarUri, setAvatarUri] = React.useState<string | null>(initialAvatarUri);

  const usePicker = colleges.length > 0 && academic !== null;

  /** 头像走 `kind:'custom'`（DSL 没有媒体 kind；`render` 就是为这种字段准备的） */
  const fields = React.useMemo<readonly FormFieldDescriptor[]>(
    () => [
      // 头像放最上面
      {
        kind: 'custom',
        name: 'avatar',
        labelKey: 'me.edit.avatar',
        // ⛔ 本地 URI 重启后失效 → 绝不落草稿
        neverDraft: true,
        render: (api) => (
          <MediaPicker
            testID="me-edit-avatar"
            value={api.value && typeof api.value === 'object' && typeof (api.value as {uri?: unknown}).uri === 'string'
              ? api.value as {uri:string;mimeType?:string|null;sizeBytes?:number|null}
              : avatarUri === null ? null : { uri: avatarUri }}
            onChange={(next) => {
              api.onChange(next);
              setAvatarUri(next?.uri ?? null);
            }}
            maxBytes={8 * 1024 * 1024}
            allowGif
            pickLabel={t('me.edit.changeAvatar')}
            avatarFallback={String(initial.nickname ?? '')}
            removeLabel={t('action.clear')}
            onPick={async () => {
              const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.8 });
              if (result.canceled) return { ok: false, reason: 'cancelled' };
              const asset = result.assets[0];
              if (!asset?.uri || !asset.mimeType || !asset.fileSize) return { ok: false, reason: 'failed' };
              return { ok: true, image: { uri: asset.uri, mimeType: asset.mimeType, sizeBytes: asset.fileSize } };
            }}
          />
        ),
      },
      TEXT_FIELDS[0],
      ...(usePicker
        ? [{
            kind: 'custom' as const,
            name: 'academic',
            labelKey: 'me.edit.college' as const,
            initialValue: academic,
            render: (api: { value: unknown; onChange: (next: unknown) => void }) => (
              <AcademicPicker colleges={colleges} value={(api.value ?? academic) as AcademicValue} onChange={api.onChange} />
            ),
          }]
        : [TEXT_FIELDS[1], TEXT_FIELDS[3]]),
      {
        kind: 'custom',
        name: 'grade',
        labelKey: 'me.edit.grade',
        render: (api) => (
          <Select testID="me-edit-grade" label={t('me.edit.grade')} placeholder={t('me.edit.pick')}
            options={gradeOptions(String(initial.grade ?? ''))} value={String(api.value ?? '') || null} onChange={api.onChange} />
        ),
      },
      ...VISIBILITY_FIELDS,
    ],
    [avatarUri, t, usePicker, academic, colleges, initial.grade, initial.nickname]
  );

  const invalidateRef = React.useRef(invalidate);
  invalidateRef.current = invalidate;

  const form = useForm({
    formId: 'me:edit',
    fields,
    initialValues: usePicker ? { ...initial, academic } : initial,
    onSubmit: async (values) => {
      await updateProfileInfo(withAcademic(formValuesToProfileBody(values), usePicker ? values.academic as AcademicValue : null));
      const avatar = avatarUploadFile(values.avatar);
      if (avatar) await updateAvatar(avatar);
      // 保存成功 → 显式失效资料 query（返回「我的」立即是新值，⛔ 不靠"下一页碰巧重拉"）
      await invalidateRef.current();
    },
  });

  const labels = React.useMemo<FormLabels>(
    () => ({
      submit: t('action.save'),
      cancel: t('action.cancel'),
      errorSummaryTitle: t('form.summary.title'),
      leaveTitle: t('form.leave.title'),
      leaveBody: t('form.leave.body'),
      leaveConfirm: t('form.leave.confirm'),
      leaveCancel: t('form.leave.cancel'),
    }),
    [t]
  );

  return (
    <Form
      testID="me-edit-form"
      titleKey="me.edit.title"
      submitInTopBar
      guardNavigation
      form={form}
      sections={[{ title: 'me.edit.section', fields }]}
      labels={labels}
      semantic="update"
      onSettled={() => router.back()}
      onCancel={() => router.back()}
      onRetrySubmit={() => void form.submit()}
    />
  );
}
