/** Stats carried by an inventory item. All numeric fields stack additively. */
export interface D2ItemStats {
  damageMin?: number;
  damageMax?: number;
  /** Throwing weapons: base range used when the weapon is thrown. */
  throwDamageMin?: number;
  throwDamageMax?: number;
  armor?: number;
  plusDamage?: number;
  plusDamageMin?: number;
  plusStrength?: number;
  plusDexterity?: number;
  plusVitality?: number;
  plusEnergy?: number;
  plusLife?: number;
  plusMana?: number;
  lifePerLevel?: number;
  manaPerLevel?: number;
  lifePercent?: number;
  manaPercent?: number;
  attackSpeedPercent?: number;
  fasterCastPercent?: number;
  movementSpeedPercent?: number;
  armorPercent?: number;
  armorPerLevel?: number;
  enhancedDamagePercent?: number;
  /** +% Enhanced Maximum Damage: lifts a weapon's top end alone. */
  enhancedMaxDamagePercent?: number;
  plusDamagePerLevel?: number;
  elementalDamageMin?: number;
  elementalDamageMax?: number;
  /** +% damage to one school of spell damage, as the game's "extra-" rows give it. */
  fireSkillDamagePercent?: number;
  coldSkillDamagePercent?: number;
  lightningSkillDamagePercent?: number;
  poisonSkillDamagePercent?: number;
  magicSkillDamagePercent?: number;
  fireDamage?: number;
  coldDamage?: number;
  lightningDamage?: number;
  poisonDamage?: number;
  lifeStealPercent?: number;
  manaStealPercent?: number;
  crushingBlowPercent?: number;
  deadlyStrikePercent?: number;
  openWoundsPercent?: number;
  magicFindPercent?: number;
  goldFindPercent?: number;
  damageReductionFlat?: number;
  damageReductionPercent?: number;
  allResistPercent?: number;
  fireResistPercent?: number;
  coldResistPercent?: number;
  lightningResistPercent?: number;
  poisonResistPercent?: number;
  magicResistPercent?: number;
  replenishLife?: number;
  thorns?: number;
  lightRadius?: number;
  extraExperiencePercent?: number;
  requiresStrength?: number;
  requiresDexterity?: number;
  allSkills?: number;
  grantsTownPortal?: number;
  /** Oskills from equipment: full rank across classes, capped at +3 for native classes. */
  oskillLevels?: Record<string, number>;
  plusSkillLevels?: Record<string, number>;
  slowsTargetPercent?: number;
  enemyFireResistReductionPercent?: number;
  enemyColdResistReductionPercent?: number;
  enemyLightningResistReductionPercent?: number;
  enemyPoisonResistReductionPercent?: number;
  enemyMagicResistReductionPercent?: number;
  enemyPhysicalResistReductionPercent?: number;

  /** To-hit values. The survivor combat model has no enemy defense, so these
   *  are surfaced as character-sheet stats rather than a miss chance. */
  attackRating?: number;
  attackRatingPercent?: number;
  attackRatingPerLevel?: number;
  attackRatingPercentPerLevel?: number;
  attackRatingVsDemons?: number;
  attackRatingVsUndead?: number;
  damageToDemonsPercent?: number;
  damageToUndeadPercent?: number;

  fasterHitRecoveryPercent?: number;
  fasterBlockRatePercent?: number;
  /** Percent of maximum mana regained each second by equipment. */
  manaRegenPercent?: number;
  /** The rank of an aura a worn item runs, as "aura when equipped". */
  equippedAuraResistFire?: number;
  equippedAuraMeditation?: number;
  equippedAuraSanctuary?: number;
  equippedAuraMight?: number;
  equippedAuraConcentration?: number;
  equippedAuraFanaticism?: number;
  equippedAuraConviction?: number;
  equippedAuraCleansing?: number;
  equippedAuraHolyFreeze?: number;
  equippedAuraHolyShock?: number;
  equippedAuraVigor?: number;
  equippedAuraThorns?: number;
  /** Additive percentage points on the 75 cap of each resistance. */
  maxFireResistPercent?: number;
  maxColdResistPercent?: number;
  maxLightningResistPercent?: number;
  maxPoisonResistPercent?: number;
  /** Additive percentage points on the class's maximum stamina. */
  maxStaminaPercent?: number;
  increasedBlockPercent?: number;
  magicDamageReductionFlat?: number;
  maxStamina?: number;
  healStaminaPercent?: number;
  /** Percent reduction of the stamina drained while running. */
  slowerStaminaDrainPercent?: number;
  damageTakenToManaPercent?: number;
  hitCausesMonsterFleePercent?: number;
  lifeAfterEachKill?: number;
  manaAfterEachKill?: number;
  quantity?: number;
  requirementsPercent?: number;
  freezeLengthReductionPercent?: number;
  poisonLengthReductionPercent?: number;

  /** Flags are stored as 1 so equipmentStatTotal can sum them like any other stat. */
  ignoreTargetDefense?: number;
  knockback?: number;
  preventMonsterHeal?: number;
  cannotBeFrozen?: number;
  slainMonstersRestInPeace?: number;
  piercingAttackPercent?: number;
  vendorPriceReductionPercent?: number;
  sunderFire?: number;
  sunderCold?: number;
  sunderLightning?: number;
  sunderPoison?: number;
  sunderMagic?: number;
  sunderPhysical?: number;
  indestructible?: number;
  selfRepairSeconds?: number;
  replenishQuantitySeconds?: number;
  sockets?: number;

  necromancerClassSkillLevel?: number;
  necromancerTreeSkillLevels?: Record<string, number>;
  necromancerSkillLevels?: Record<string, number>;
  sorceressClassSkillLevel?: number;
  sorceressTreeSkillLevels?: Record<string, number>;
  sorceressSkillLevels?: Record<string, number>;
  druidClassSkillLevel?: number;
  druidTreeSkillLevels?: Record<string, number>;
  druidSkillLevels?: Record<string, number>;
  paladinClassSkillLevel?: number;
  paladinTreeSkillLevels?: Record<string, number>;
  paladinSkillLevels?: Record<string, number>;
  amazonClassSkillLevel?: number;
  amazonTreeSkillLevels?: Record<string, number>;
  amazonSkillLevels?: Record<string, number>;
  warlockClassSkillLevel?: number;
  warlockTreeSkillLevels?: Record<string, number>;
  warlockSkillLevels?: Record<string, number>;
  assassinClassSkillLevel?: number;
  assassinTreeSkillLevels?: Record<string, number>;
  assassinSkillLevels?: Record<string, number>;
  barbarianClassSkillLevel?: number;
  barbarianTreeSkillLevels?: Record<string, number>;
  barbarianSkillLevels?: Record<string, number>;
}
