import {GPNContext} from "../../../tsclasses/api.ts";

type ColumnLikeYouSeeEmConfig = {
    Lanes: number[]
    Relative?: boolean
}

type PendingPlant = ColumnLikeYouSeeEmConfig & {
    PlantType: string
    PlantData: any
    PlantId: any
    Replanting: boolean
    Boosted: boolean
    FoodBoost: boolean
    LastStandPrepareStarted: boolean
}

type PendingEvolution = PendingPlant & {
    Source: any
    TargetPlantType: string
}

export function init(ctx: GPNContext) {
    ctx.events.on("engine:ready", () => {
        const levelController = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/levelController.ts")
        const LnC = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/LnC.ts")
        const plants = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/Plants.ts").plants
        const Plant = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/Plant.ts")
        const AnimationController = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/AnimationController.ts")
        const Square = ctx.unsafe.engine.getSystemModule("chunks:///_virtual/Square.ts")

        const cc = ctx.unsafe.engine.getCc()
        const proto = LnC.LnC.prototype

        const ghostPrefabs = new Map<any, Promise<any>>()

        let previewGhosts: any[] = []
        let previewSource: any = null
        let previewCard: any = null
        let previewUpdate = 0
        let renderedUpdate = -1

        const getConfig = (): ColumnLikeYouSeeEmConfig | null => {
            const config = levelController.LevelPlay.component.ColumnLikeYouSeeEm

            if (!config || !Array.isArray(config.Lanes)) {
                return null
            }

            return {
                Lanes: config.Lanes.filter((lane: number) => Number.isInteger(lane)),
                Relative: config.Relative !== false
            }
        }

        const getTargets = (source: any, config: ColumnLikeYouSeeEmConfig) => {
            const laneIndexes = config.Relative === false
                ? config.Lanes
                : config.Lanes.map(lane => source.lIndex + lane)

            return [...new Set(laneIndexes)]
                .filter(lane => Number.isInteger(lane))
                .map(lane => Square.Square.getLnC(lane, source.cIndex))
                .filter((target: any) =>
                    target &&
                    target !== source &&
                    target.isInLawn() &&
                    target.lIndex >= 0 &&
                    target.cIndex === source.cIndex
                )
        }

        const clearPreview = () => {
            for (const ghost of previewGhosts) {
                if (ghost?.isValid) {
                    ghost.removeFromParent()
                    ghost.destroy()
                }
            }

            previewGhosts = []
            previewSource = null
            previewCard = null
            renderedUpdate = -1
        }

        const loadGhostPrefab = (plantType: string) => {
            const plantInfo = plants.getPlantEnumWithPropByPlantTypes(plantType)
            let prefab = ghostPrefabs.get(plantInfo.id)

            if (!prefab) {
                prefab = plants.loadPlantsInCard(plantInfo.id, false, plantInfo.spf?.RES).then((result: any) => result.plantDIS)
                ghostPrefabs.set(plantInfo.id, prefab!)
            }

            return prefab
        }

        const showPreview = async (source: any, card: any, config: ColumnLikeYouSeeEmConfig, update: number) => {
            if (!source.index) {
                return
            }

            const plantData = card.TypeData ?? plants.getPlantType(card.Type)
            const sourceEvolution = source.plantEvolvable(plantData)
            const displayType = sourceEvolution?.recipe.TargetPlantType ?? card.Type
            const plantInfo = plants.getPlantEnumWithPropByPlantTypes(displayType)
            const targets = getTargets(source, config)

            if (!targets.length) {
                return
            }

            const sourceGhosts = source.ghostPoint.children.slice()
            let prefab: any = null

            if (!sourceGhosts.length) {
                prefab = await loadGhostPrefab(displayType)
            }

            if (update !== previewUpdate || previewSource !== source || previewCard !== card) {
                return
            }

            const sourcePlantPosition = source.plantPoint.worldPosition
            const startingHeight = source.UIInGame.currentPlantStartingHeight ?? 0

            for (const target of targets) {
                const targetEvolution = target.plantEvolvable(plantData)
                const replantable = !sourceEvolution && target.replantable(plantInfo.id)
                const available = !sourceEvolution && target.putPlantAvailable(true, plantInfo.id, true, true, plantInfo.spf)

                if (sourceEvolution ? !targetEvolution : !replantable && !available) {
                    continue
                }

                if (!target.ghostPoint?.isValid || !target.ghostPoint.parent || !target.plantPoint?.isValid) {
                    continue
                }

                const targetPlantPosition = target.plantPoint.worldPosition

                if (sourceGhosts.length) {
                    for (const sourceGhost of sourceGhosts) {
                        const ghost = cc.instantiate(sourceGhost)
                        ghost.parent = target.ghostPoint.parent
                        ghost.setLayerWithAllChildren(target.ghostPoint.layer)
                        ghost.worldPosition = targetPlantPosition.clone().add3f(
                            sourceGhost.worldPosition.x - sourcePlantPosition.x,
                            sourceGhost.worldPosition.y - sourcePlantPosition.y,
                            sourceGhost.worldPosition.z - sourcePlantPosition.z
                        )
                        previewGhosts.push(ghost)
                    }
                } else {
                    const ghost = cc.instantiate(prefab)
                    ghost.parent = target.ghostPoint.parent
                    ghost.setLayerWithAllChildren(target.ghostPoint.layer)
                    ghost.worldPosition = targetPlantPosition.clone().add3f(0, startingHeight, 0)

                    const animation = ghost.getComponent(AnimationController.AnimationController)
                    animation.playIdle(0, 0)
                    animation.timeScale = 0
                    animation.selfFixTimeScale = true
                    animation.readCostumeByType(card.Type)

                    previewGhosts.push(ghost)
                }
            }
        }

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "plantGhost",
            handler: async ({args, thisArg, callNext}) => {
                const card = thisArg.UIInGame?.currentCF
                if (!card) {
                    return callNext(...args)
                }
                const hovered = !args[0] && thisArg.indexPoint && card

                if (hovered && (previewSource !== thisArg || previewCard !== card)) {
                    clearPreview()
                    previewSource = thisArg
                    previewCard = card
                    previewUpdate++
                } else if (!hovered && previewSource === thisArg) {
                    clearPreview()
                    previewUpdate++
                }

                const update = previewUpdate
                const result = await callNext(...args)

                if (!hovered || update !== previewUpdate || previewSource !== thisArg || previewCard !== card || renderedUpdate === update) {
                    return result
                }

                const config = getConfig()
                if (!config?.Lanes.length) {
                    clearPreview()
                    return result
                }

                renderedUpdate = update
                await showPreview(thisArg, card, config, update)
                return result
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "PlaceUIPlant",
            handler: ({args, thisArg, callNext}) => {
                const config = getConfig()

                const card = thisArg.UIInGame?.currentCF
                if (!card) {
                    return callNext(...args)
                }

                if (!config?.Lanes.length || !card) {
                    return callNext(...args)
                }

                clearPreview()
                previewUpdate++

                const plantInfo = plants.getPlantEnumWithPropByPlantTypes(card.Type)
                const plantData = card.TypeData ?? plants.getPlantType(card.Type)
                const evolution = thisArg.plantEvolvable(plantData)

                const pending: PendingPlant = {
                    ...config,
                    PlantType: card.Type,
                    PlantData: plantData,
                    PlantId: plantInfo.id,
                    Replanting: !!thisArg.replantable(plantInfo.id),
                    Boosted: !!card.BOOSTED,
                    FoodBoost: !!card.PF?.BOOST,
                    LastStandPrepareStarted: !!levelController.LevelPlay.component.lastStandPrepareStarted
                }

                thisArg.___columnLikeYouSeeEmPendingPlant = pending

                let evolutionPending: PendingEvolution | null = null

                if (evolution) {
                    evolutionPending = {
                        ...pending,
                        Source: thisArg,
                        TargetPlantType: evolution.recipe.TargetPlantType
                    }

                    evolution.plant.___columnLikeYouSeeEmPendingEvolution = evolutionPending
                }

                const result = callNext(...args)

                thisArg.scheduleOnce(() => {
                    if (thisArg.___columnLikeYouSeeEmPendingPlant === pending) {
                        thisArg.___columnLikeYouSeeEmPendingPlant = null
                    }

                    if (evolutionPending && evolution.plant.___columnLikeYouSeeEmPendingEvolution === evolutionPending) {
                        evolution.plant.___columnLikeYouSeeEmPendingEvolution = null
                    }
                })

                return result
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: proto,
            methodName: "SpawnPlantByType",
            handler: async ({args, thisArg, callNext}) => {
                const pending: PendingPlant | null = thisArg.___columnLikeYouSeeEmPendingPlant

                if (!pending) {
                    return callNext(...args)
                }

                thisArg.___columnLikeYouSeeEmPendingPlant = null

                const mainPlant = await callNext(...args)
                if (!mainPlant) {
                    return mainPlant
                }

                const plantInfo = plants.getPlantEnumWithPropByPlantTypes(args[0])

                for (const target of getTargets(thisArg, pending)) {
                    const replantable = target.replantable(plantInfo.id)
                    const available = target.putPlantAvailable(true, plantInfo.id, true, true, plantInfo.spf)

                    if (!replantable && !available) {
                        continue
                    }

                    const plant = await target.SpawnPlantByType(...args)

                    if (plant && !replantable && !pending.Replanting && pending.Boosted && pending.FoodBoost && !pending.LastStandPrepareStarted) {
                        plant.food()
                    }
                }

                return mainPlant
            }
        })

        ctx.unsafe.hooks.wrapMethod({
            target: Plant.Plant.prototype,
            methodName: "transIntoAnotherPlant",
            handler: async ({args, thisArg, callNext}) => {
                const pending: PendingEvolution | null = thisArg.___columnLikeYouSeeEmPendingEvolution

                if (!pending || args[0] !== pending.TargetPlantType) {
                    return callNext(...args)
                }

                thisArg.___columnLikeYouSeeEmPendingEvolution = null

                const mainPlant = await callNext(...args)
                if (!mainPlant) {
                    return mainPlant
                }

                for (const target of getTargets(pending.Source, pending)) {
                    const evolution = target.plantEvolvable(pending.PlantData)
                    if (!evolution) {
                        continue
                    }

                    const basePlant = evolution.plant
                    const recipe = evolution.recipe
                    const basePlantMerges = basePlant.objdataOwn.EvolutionRecipes
                    const basePlantType = basePlant.Plant_Type
                    const evolvedPlant = await basePlant.transIntoAnotherPlant(recipe.TargetPlantType)

                    if (!evolvedPlant) {
                        continue
                    }

                    const evolved = new levelController.EvolvedPlant()
                    evolved.BasePlantMerges = basePlantMerges
                    evolved.BasePlantType = basePlantType
                    evolved.MaxCount = recipe.MaxCount
                    evolved.Name = recipe.Name
                    evolved.Plant = evolvedPlant
                    evolved.BasePlantCostume = evolvedPlant.anmControl.currentCos

                    if (recipe.ReadOthersCostume) {
                        evolvedPlant.anmControl.readCostumeByType(recipe.OtherPlantType)
                    }

                    levelController.LevelPlay.addEvolvedPlant(evolved)
                }

                return mainPlant
            }
        })
    })
}