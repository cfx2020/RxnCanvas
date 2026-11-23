#include <array>
#include <gtest/gtest.h>

#include "layout/molecule_layout_graph.h"

using namespace indigo;

TEST(MoleculeLayoutOutline, UsesNearestIntersectionRegardlessOfEdgeOrder)
{
    for (bool far_first : {false, true})
    {
        SCOPED_TRACE(far_first);
        MoleculeLayoutGraphSimple graph;
        const std::array<Vec2f, 6> positions = {
            Vec2f(0, -10), Vec2f(0, 10), Vec2f(-2, -8), Vec2f(2, -8), Vec2f(-2, 8), Vec2f(2, 8)};
        for (int i = 0; i < static_cast<int>(positions.size()); ++i)
            graph.getPos(graph.addLayoutVertex(i, ELEMENT_DRAWN)) = positions[i];

        graph.addLayoutEdge(0, 1, 0, ELEMENT_DRAWN);
        if (far_first)
        {
            graph.addLayoutEdge(4, 5, 1, ELEMENT_DRAWN);
            graph.addLayoutEdge(2, 3, 2, ELEMENT_DRAWN);
        }
        else
        {
            graph.addLayoutEdge(2, 3, 1, ELEMENT_DRAWN);
            graph.addLayoutEdge(4, 5, 2, ELEMENT_DRAWN);
        }
        graph.addLayoutEdge(1, 3, 3, ELEMENT_DRAWN);
        graph.addLayoutEdge(1, 5, 4, ELEMENT_DRAWN);

        graph._buildOutline();

        ASSERT_NE(graph._outline, nullptr);
        ASSERT_GE(graph._outline->size(), 2);
        EXPECT_FLOAT_EQ((*graph._outline)[1].x, 0);
        EXPECT_FLOAT_EQ((*graph._outline)[1].y, -8);
    }
}

TEST(MoleculeLayoutOutline, RejectsStalledCrossingAdjustment)
{
    MoleculeLayoutGraphSimple graph;
    const std::array<Vec2f, 4> positions = {
        Vec2f(0, 100000000), Vec2f(32, 100000032), Vec2f(-64, 100000000), Vec2f(64, 100000000)};
    for (int i = 0; i < static_cast<int>(positions.size()); ++i)
        graph.getPos(graph.addLayoutVertex(i, ELEMENT_DRAWN)) = positions[i];
    graph.addLayoutEdge(0, 1, 0, ELEMENT_NOT_DRAWN);
    graph.addLayoutEdge(2, 3, 1, ELEMENT_DRAWN);
    graph.addLayoutEdge(1, 3, 2, ELEMENT_DRAWN);

    EXPECT_THROW(graph._attachCrossingEdges(), MoleculeLayoutGraph::Error);
}

TEST(MoleculeLayoutOutline, RejectsZeroLengthEdgeWithoutWritingInvalidCoordinates)
{
    MoleculeLayoutGraphSimple graph;
    graph.getPos(graph.addLayoutVertex(0, ELEMENT_DRAWN)) = Vec2f(2, 3);
    graph.getPos(graph.addLayoutVertex(1, ELEMENT_DRAWN)) = Vec2f(2, 3);
    const int edge = graph.addLayoutEdge(0, 1, 0, ELEMENT_DRAWN);

    EXPECT_THROW(graph._shiftEdge(edge, 0.2f), MoleculeLayoutGraph::Error);
    EXPECT_FLOAT_EQ(graph.getPos(0).x, 2);
    EXPECT_FLOAT_EQ(graph.getPos(0).y, 3);
    EXPECT_FLOAT_EQ(graph.getPos(1).x, 2);
    EXPECT_FLOAT_EQ(graph.getPos(1).y, 3);
}

TEST(MoleculeLayoutOutline, ResolvesAnOrdinaryCrossingAdjustment)
{
    MoleculeLayoutGraphSimple graph;
    const std::array<Vec2f, 4> positions = {Vec2f(0, 0), Vec2f(1, 1), Vec2f(-1, 0), Vec2f(1, 0)};
    for (int i = 0; i < static_cast<int>(positions.size()); ++i)
        graph.getPos(graph.addLayoutVertex(i, ELEMENT_DRAWN)) = positions[i];
    graph.addLayoutEdge(0, 1, 0, ELEMENT_NOT_DRAWN);
    graph.addLayoutEdge(2, 3, 1, ELEMENT_DRAWN);
    graph.addLayoutEdge(1, 3, 2, ELEMENT_DRAWN);

    graph._attachCrossingEdges();

    EXPECT_EQ(graph.getEdgeType(0), ELEMENT_NOT_PLANAR);
}
