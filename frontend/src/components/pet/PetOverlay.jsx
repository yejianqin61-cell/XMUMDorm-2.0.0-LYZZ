import { useEffect, useState } from 'react';
import PetCard from './PetCard';
import { loadPetConfig } from '../../pet/engine/config';
import { setPetVisible, usePetVisible } from '../../pet/visibility';
import { useLanguage } from '../../context/LanguageContextState';

const hide = () => setPetVisible(false);

/**
 * 桌宠容器（对应 dsh-pet client/pet.ts 的 PetMulti，MIT License 移植）：
 * 拉取 /pet/config.json 成品配置 → 渲染全部 display 含 web 的宠物实例。
 * 默认不显示，也不拉配置和动画；在「设置」里打开，右键菜单「隐藏桌宠」等同关掉该开关。
 * 双语：跟随站点 LanguageContext（zh/en），菜单/工具项/碎碎念文案与宠物名按 lang 切换。
 */
export default function PetOverlay() {
  const { lang } = useLanguage();
  const visible = usePetVisible();
  const [cfg, setCfg] = useState(null);

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    loadPetConfig().then((c) => {
      if (alive) setCfg(c);
    });
    return () => {
      alive = false;
    };
  }, [visible]);

  if (!visible || !cfg) return null;
  const pets = cfg.pets.filter((p) => p.display === 'web' || p.display === 'both');

  return (
    <div className="pet-overlay">
      {pets.map((pet) => <PetCard key={pet.id} cfg={cfg} pet={pet} lang={lang} onHide={hide} />)}
    </div>
  );
}
